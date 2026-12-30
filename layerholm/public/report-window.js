'use strict';
/* Layerholm – the report window (bug, printer problem, wish): the text, the choice between GitHub and e-mail, the pictures, and the section
   in "My account". Layerholm sends nothing itself: GitHub opens in the browser, e-mail opens the person's own mail program (mailto link).
   Used by help.js (helpReportIssue) and auth-ui.js. Depends on: basics.js, forms.js, report-images.js.
   Classic script: all top-level names are global. */
// Prefix: report – global names in this file are called report… or REPORT_… (tools/global-names.mjs checks this)

/** @typedef {'bug'|'wish'|'diagnosis'} ReportKind */
/** @typedef {{ way: string, mail: string|null }} ReportChoice answer of GET comfort/report-way */

const REPORT_TITLES = { bug: 'Fehler melden', wish: 'Wunsch äußern', diagnosis: 'Problem mit dem Drucker melden' };
const REPORT_SUBJECTS = { bug: 'Layerholm: Fehler', wish: 'Layerholm: Wunsch', diagnosis: 'Layerholm: Drucker-Problem' };
const REPORT_MAILTO_MAX = 1900; // Windows cuts longer links off (about 2000 characters)
const REPORT_PASTE_HERE = 'Bitte füge hier den kopierten Text ein.';
const REPORT_NO_PROJECT_HTML = '<p class="muted small">Es ist keine Projektseite eingetragen. Schick den Text an die Person, von der du Layerholm hast.</p>';

/**
 * mailto link with subject and text. A text too long for the link stays out: it is copied instead.
 * @param {string} address project address
 * @param {string} subject
 * @param {string} text
 * @returns {{ url: string, long: boolean }}
 */
function reportMailUrl(address, subject, text) {
  /** @param {string} body @returns {string} */
  const link = (body) => `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
    body.replace(/\p{Surrogate}/gu, '').replace(/\r?\n/g, '\r\n'))}`;
  const url = link(text);
  return url.length > REPORT_MAILTO_MAX ? { url: link(REPORT_PASTE_HERE), long: true } : { url, long: false };
}

/** Ways this installation offers. @param {{ issue_url: string|null }} report @param {ReportChoice} choice @returns {string[]} */
const reportWays = (report, choice) => [...(report.issue_url ? ['github'] : []), ...(choice.mail ? ['mail'] : [])];

/** The question which way to take. @returns {string} HTML */
const reportAskHtml = () => `<div id="report-ask" hidden><p><b>Wie möchtest du melden?</b></p>
    <button type="button" class="btn block" data-way="github">Mit GitHub-Konto</button>
    <p class="muted small">Die Meldung ist öffentlich. Antworten siehst du bei GitHub.</p>
    <button type="button" class="btn block" data-way="mail">Per E-Mail</button>
    <p class="muted small">Nur der Entwickler liest die Mail. Er sieht deine Mailadresse.</p>
    <label class="check"><input type="checkbox" id="report-remember" checked> Auswahl merken</label></div>`;

/** What to do on GitHub. @param {string} url issue page @returns {string} HTML */
const reportGithubHtml = (url) => `<div data-part="github" hidden><p class="muted small">Kopiere den Text und füge ihn auf der Projektseite als neue
    Meldung ein (GitHub nennt sie „Issue“). Dort brauchst du ein kostenloses GitHub-Konto. Die Meldung ist öffentlich, also lies sie vor dem Absenden noch einmal durch.</p>
    <p class="muted small shot-hint">Layerholm hängt die Bilder nicht an. Speichere sie und zieh sie auf der GitHub-Seite ins Textfeld${shotCanCopy()
    ? ', oder tippe „Bild kopieren“ und füge sie dort ein' : ''}.</p>
    <a class="btn block" id="report-issue-link" href="${esc(url)}" target="_blank" rel="noopener">GitHub-Seite öffnen</a></div>`;

/** What to do by e-mail. @param {string} address @returns {string} HTML */
const reportMailHtml = (address) => `<div data-part="mail" hidden><p class="muted small">„Per E-Mail senden“ öffnet dein Mailprogramm mit Betreff und Text.
    Lies die Mail und sende sie dort selbst ab. Der Entwickler sieht deine Mailadresse. Beim Lesen hilft ihm die KI Claude von Anthropic.
    Was mit deiner Mail passiert, steht auf der Projektseite unter „Datenschutz“.</p>
    <p class="muted small shot-hint">Layerholm hängt die Bilder nicht an die Mail an. Speichere sie und hänge sie in deinem Mailprogramm selbst an.
    Nimmst du „Teilen“, wähle deine Mail-App und trage ${esc(address)} als Empfänger ein.</p>
    <a class="btn block" id="report-mail" target="_blank" rel="noopener">Per E-Mail senden</a>
    <div class="small warn-txt" id="report-mail-note" role="status"></div></div>`;

/** Content of the window. @param {{ text: string, issue_url: string|null }} report @param {ReportChoice} choice @returns {string} HTML */
function reportBodyHtml(report, choice) {
  const ways = reportWays(report, choice);
  return `<p class="muted small" data-css="margin-top:0">Ersetze im Textfeld die Fragen in Klammern durch deine Antworten. Layerholm sendet nichts selbst.
      Die App schreibt keine Adressen, Namen und Schlüssel in den Text.</p>
      ${ways.length > 1 ? reportAskHtml() : ''}
      <label class="field">Dein Meldetext<textarea id="report-text" rows="12">${esc(report.text)}</textarea></label>
      ${shotPartHtml()}
      ${report.issue_url ? reportGithubHtml(report.issue_url) : ''}${choice.mail ? reportMailHtml(choice.mail) : ''}
      ${ways.length ? '' : REPORT_NO_PROJECT_HTML}
      ${ways.length > 1 ? '<p><button type="button" class="btn sm" id="report-other" hidden>Anderen Weg wählen</button></p>' : ''}`;
}

/** Show the chosen way, or the question (way = ''). @param {HTMLFormElement} form @param {string} way @returns {void} */
function reportShowWay(form, way) {
  form.dataset.way = way;
  $$('[data-part]', form).forEach((part) => { part.hidden = part.dataset.part !== way; });
  const ask = $('#report-ask', form), other = $('#report-other', form);
  if (ask) ask.hidden = !!way;
  if (other) other.hidden = !way;
}

/** A way was tapped: show it and, with the tick set, keep it for this account. @param {HTMLFormElement} form @param {string} way @returns {Promise<void>} */
async function reportChoose(form, way) {
  reportShowWay(form, way);
  if (!(/** @type {HTMLInputElement} */ ($('#report-remember', form))).checked) return;
  try { await api('PUT', 'comfort/report-way', { way }); } catch (e) { fail(e); }
}

/** Keep the mailto link up to date and copy a long text when it is tapped. @param {HTMLFormElement} form @param {ReportKind} kind @param {string} address */
function reportWireMail(form, kind, address) {
  const area = /** @type {HTMLTextAreaElement} */ ($('#report-text', form)), link = /** @type {HTMLAnchorElement} */ ($('#report-mail', form));
  const note = $('#report-mail-note', form);
  /** New link for the text as it is now. @returns {boolean} too long for the link */
  const refresh = () => {
    const mail = reportMailUrl(address, REPORT_SUBJECTS[kind], area.value);
    link.href = mail.url;
    note.textContent = mail.long ? 'Der Text ist zu lang für den Mail-Link. Beim Tippen auf „Per E-Mail senden“ kopiert Layerholm ihn. Füge ihn in die Mail ein.' : '';
    return mail.long;
  };
  area.addEventListener('input', refresh);
  link.addEventListener('click', async () => {
    if (refresh() && !await helpCopyReportInfo(area.value, area)) note.textContent = 'Kopieren ging nicht. Markiere den Text und kopiere ihn selbst.';
  });
  refresh();
}

/** Ask before closing throws away typed text or pictures. @param {HTMLFormElement} form @param {() => boolean} dirty @param {AbortSignal} signal */
function reportWireClose(form, dirty, signal) {
  /** May the window go? @returns {boolean} */
  const mayClose = () => !dirty() || confirm(FORM_DISCARD_QUESTION);
  form.dataset.ownClose = '1'; // asks below
  form.addEventListener('click', (ev) => {
    if (!(/** @type {HTMLElement} */ (ev.target)).closest('[data-close]') || mayClose()) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
  /** Escape key and the back gesture of the phone. @param {any} ev */
  const leave = (ev) => {
    if (!form.isConnected || (ev.type === 'keydown' && ev.key !== 'Escape')) return;
    ev.preventDefault();
    if (mayClose()) formModal.close();
  };
  for (const type of ['keydown', 'cancel']) formModal.addEventListener(type, leave, { signal });
}

/**
 * Connect pictures, ways and the question before closing.
 * @param {ReportKind} kind
 * @param {{ text: string, issue_url: string|null }} report
 * @param {ReportChoice} choice
 * @returns {void}
 */
function reportWire(kind, report, choice) {
  const form = /** @type {HTMLFormElement} */ ($('form', formModal)), area = /** @type {HTMLTextAreaElement} */ ($('#report-text', form));
  const ways = reportWays(report, choice), before = area.value, stop = new AbortController();
  const shots = shotWire(form, { dialog: formModal, signal: stop.signal, title: REPORT_SUBJECTS[kind], text: () => area.value });
  reportWireClose(form, () => area.value !== before || !!shots.items.length, stop.signal);
  formAfterClose(() => { stop.abort(); shotClose(shots); });
  $$('[data-way]', form).forEach((b) => b.addEventListener('click', lockedClick(() => reportChoose(form, b.dataset.way))));
  $('#report-other', form)?.addEventListener('click', () => reportShowWay(form, ''));
  if (choice.mail) reportWireMail(form, kind, choice.mail);
  reportShowWay(form, ways.length > 1 ? (ways.includes(choice.way) ? choice.way : '') : ways[0] || '');
}

/**
 * Show the finished report text with the ways to send it. The window stays open after "Text kopieren".
 * @param {ReportKind} kind
 * @param {{ text: string, issue_url: string|null }} report response of GET report
 * @param {ReportChoice} choice
 * @returns {void}
 */
function reportOpen(kind, report, choice) {
  formOpenModal({
    title: REPORT_TITLES[kind], body: reportBodyHtml(report, choice), submitLabel: 'Text kopieren', cancelLabel: 'Schließen',
    /** Put text on the clipboard; window stays open. @returns {Promise<boolean>} */
    async onSubmit() {
      const area = /** @type {HTMLTextAreaElement|null} */ ($('#report-text'));
      await helpCopyReportInfo(area?.value ?? report.text, area);
      return false;
    },
  });
  if ($('#report-text')) reportWire(kind, report, choice);
}

/* ---------- "Fehler melden" in "My account" (every account for itself) ---------- */
/** Heading and card; reportSettingsSection fills or removes them. @returns {string} HTML */
function reportSettingsHtml() {
  if (!feat('report_issue') || viewerOnly()) return '';
  return `<div class="section-title"><span>Fehler melden</span></div><div class="card card-pad" id="acc-report" data-jump="acc-report">
      <div class="empty small">Lädt …</div></div>`;
}

/** The three choices. @param {string} way current one @returns {string} HTML */
const reportWayRadios = (way) => [['ask', 'Jedes Mal fragen'], ['github', 'GitHub'], ['mail', 'E-Mail']].map(([value, label]) => `<label class="check">
    <input type="radio" name="report-way" value="${value}"${way === value ? ' checked' : ''}> ${label}</label>`).join('');

/** Without a project address there is nothing to choose: the section goes. @param {HTMLElement} box @returns {void} */
function reportSettingsDrop(box) {
  const fold = box.closest('.sub-fold');
  if (fold) { fold.remove(); return; }
  box.previousElementSibling?.remove();
  box.remove();
}

/** Fill the section with the choice of this account. @param {HTMLElement} box @returns {Promise<void>} */
async function reportSettingsSection(box) {
  let choice;
  try { choice = await api('GET', 'comfort/report-way'); } catch { choice = null; }
  if (!choice?.mail) { reportSettingsDrop(box); return; }
  box.innerHTML = `<p class="small" data-css="margin-top:0">So meldest du Fehler (Bugs), Drucker-Probleme und Wünsche. Die Wahl gilt für dein Konto
      auf allen Geräten.</p>${reportWayRadios(choice.way)}
      <p class="muted small" data-css="margin-bottom:0">Layerholm speichert keine GitHub-Zugangsdaten, weder Passwort noch Token. Bei GitHub
      meldest du dich in deinem Browser an.</p>`;
  box.addEventListener('change', async (ev) => {
    try {
      await api('PUT', 'comfort/report-way', { way: /** @type {HTMLInputElement} */ (ev.target).value });
      toast('Gespeichert');
    } catch (e) { fail(e); }
  });
}
