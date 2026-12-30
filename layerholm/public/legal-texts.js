'use strict';
/* Layerholm – legal notice and privacy policy for guests who are also customers (Settings › Printing for others › "Guests are also customers").
   The sample texts carry placeholders in [square brackets]; as long as one of them remains in the saved text, the app warns. This is not legal advice:
   the operator has the texts reviewed. The gateway shows the saved text publicly (the legal-notice and privacy-policy pages). */
// Prefix: legal – global names in this file start with legal… or LEGAL_… (tools/global-names.mjs checks this)

/** Maximum number of characters per text (like LEGAL_TEXT_MAX in lib/billing/legal-texts.js) */
const LEGAL_MAX_CHARS = 8000;
/** Sentence that marks every sample as a sample (the first line, itself a placeholder) */
const LEGAL_EXAMPLE_ROW = '[BEISPIELTEXT: Passe alles in eckigen Klammern an und lösche diese Zeile. '
  + 'Lass den Text prüfen, bevor du ihn nutzt.]';
/** Rows of the two text fields */
const LEGAL_ROWS_IMPRESSUM = 12, LEGAL_ROWS_PRIVACY = 16;
/** longest placeholder in square brackets (characters) */
const LEGAL_PLACEHOLDER_MAX = 200;
/** Sample for the legal notice */
const LEGAL_EXAMPLE_IMPRESSUM = [
  LEGAL_EXAMPLE_ROW,
  '',
  'Impressum',
  '',
  'Angaben zum Anbieter dieser Seite:',
  '[Vor- und Nachname oder Firmenname]',
  '[Straße und Hausnummer]',
  '[Postleitzahl und Ort]',
  '',
  'Kontakt:',
  '[E-Mail-Adresse]',
  '[Telefonnummer, falls nötig]',
  '',
  '[Falls vorhanden: Umsatzsteuer-Identifikationsnummer oder Steuernummer]',
  '[Falls vorhanden: Eintrag im Handelsregister mit Registergericht und Nummer]',
  '[Falls nötig: Berufsbezeichnung und zuständige Stelle]',
  '',
  'Diese Seite gehört zum Gast-Zugang der Werkstatt [Name der Werkstatt]. Sie läuft mit der freien Software Layerholm. Für den Betrieb und die ' +
  'Inhalte dieser Seite ist der Anbieter oben verantwortlich, nicht der Autor der Software.'
].join('\n');
/** Sample for the privacy policy */
const LEGAL_EXAMPLE_PRIVACY = [
  LEGAL_EXAMPLE_ROW,
  '',
  'Datenschutzerklärung',
  '',
  '1. Wer ist verantwortlich?',
  '[Name der Werkstatt oder des Anbieters], [Anschrift], [E-Mail-Adresse für Datenschutzfragen]',
  '',
  '2. Welche Daten wir speichern',
  'Wenn du ein Konto im Gast-Zugang hast, speichern wir deinen Namen, einen Prüfwert deines Passworts (nicht das Passwort), die Zeit deiner ' +
  'letzten Anmeldung, deine Druckwünsche mit allen Angaben, die du eingibst, deine Nachrichten, Dateien und Fotos sowie Termine zur Abholung. ' +
  'Zum Schutz der Anmeldung speichern wir deine Internetadresse (IP). Sie wird nach [Anzahl, höchstens 7] Tagen gelöscht.',
  '[Falls du Projekte abrechnest: Hier steht, welche Angaben für Rechnungen nötig sind und wie lange du sie aufbewahren musst.]',
  '',
  '3. Wofür wir die Daten nutzen',
  'Wir bearbeiten damit deine Druckwünsche und Projekte, zeigen dir den Stand und schützen die Anmeldung. Es gibt keine Werbung und keine ' +
  'Auswertung.',
  '[Rechtsgrundlage: Hier trägst du ein, was für deinen Fall zutrifft.]',
  '',
  '4. Wie lange wir die Daten behalten',
  'Dein Konto läuft nach der Frist ab, die wir bei der Einladung festlegen. Abgeschlossene Wünsche löscht der Gast-Zugang [Anzahl, Vorgabe: 30] Tage ' +
  'nach dem Abschluss. Sicherungen der Werkstatt enthalten deine Daten bis zum Ende ihrer Aufbewahrung, nach der Voreinstellung rund 13 Monate, ' +
  'auch auf dem NAS und im Stand vorher. Eine Löschliste merkt sich nur eine Nummer und einen Prüfwert deines Namens. Ein ' +
  'Zurückspielen einer Sicherung holt gelöschte Gäste und ihre Daten nicht zurück.',
  '',
  '5. Dienste dazwischen',
  'Ist der Gast-Zugang aus dem Internet erreichbar, sehen Dienste dazwischen Daten: der Reverse-Proxy beim Betreiber, der DynDNS-Anbieter (er sieht ' +
  'die öffentliche Adresse der Werkstatt, nicht deine) und die Zertifizierungsstelle (zum Beispiel Let\'s Encrypt; sie sieht den Namen der ' +
  'Adresse, Zertifikate sind öffentlich protokolliert).',
  'Meldet die Software der Werkstatt etwas zu deinem Wunsch per Telegram, ntfy, E-Mail oder an eine eigene Adresse (Webhook), sehen diese ' +
  'Benachrichtigungsdienste den Text. Er kann den Titel deines Wunschs enthalten.',
  '[Hier trägst du die Dienste ein, die du wirklich nutzt.]',
  '',
  '6. Deine Rechte',
  'Du kannst Auskunft über deine Daten verlangen, falsche Angaben berichtigen lassen, die Löschung oder Einschränkung verlangen, widersprechen ' +
  'und deine Daten in einem gängigen Format erhalten. Dein Konto kannst du im Gast-Zugang jederzeit selbst löschen. Dann löschen wir alles von ' +
  'dir: Konto, alle Wünsche (auch angenommene), Dateien, Fotos, Nachrichten und Termine. Was wir schon gedruckt haben, bleibt ' +
  'in unserer eigenen Übersicht ohne deinen Namen und ohne deine Dateien. Eigene Notizen, in denen dein Name vorkommt, müssen wir selbst ändern. ' +
  '[Steht dein Name auf einer Rechnung, bleibt er dort. Trag ein, was bei dir gilt.]',
  'Du kannst dich bei der Datenschutz-Aufsichtsbehörde deines Bundeslands beschweren.',
  '',
  '7. Kontakt',
  '[E-Mail-Adresse oder Anschrift für Anfragen]'
].join('\n');

/**
 * Does the text still contain a placeholder in square brackets (or is it empty)?
 * @param {unknown} text stored text
 * @returns {boolean} true: not yet adjusted
 */
const legalUnfinished = (text) => !String(text ?? '').trim() || new RegExp(`\\[[^\\]\\n]{1,${LEGAL_PLACEHOLDER_MAX}}\\]`).test(String(text));

/**
 * Hint in the app while one of the two texts is empty or contains placeholders (only shown with "Guests are also customers" on).
 * @param {Record<string, any>} s settings
 * @returns {string} HTML (empty when everything is adjusted or the switch is off)
 */
function legalHintHtml(s) {
  if (String(s.guest_customers ?? 0) !== '1') return '';
  const open = [legalUnfinished(s.guest_imprint) ? 'Impressum' : '', legalUnfinished(s.guest_privacy_policy) ? 'Datenschutzerklärung' : ''].filter(Boolean);
  if (!open.length) return '';
  return `<div class="notice warn" id="legal-hint" data-css="display:block"><b>${open.join(' und ')} ${open.length > 1 ? 'sind noch' : 'ist noch'} nicht angepasst.</b>
    Solange der Text leer ist oder Platzhalter in [eckigen Klammern] enthält, zeigst du Gästen kein fertiges Impressum und keine fertige Datenschutzerklärung.
    Trag deine Angaben ein, lass den Text prüfen und speichere ihn.</div>`;
}

/**
 * Section "Guests are also customers": switch; when on, two text fields (prefilled with the sample if nothing is saved yet).
 * @param {Record<string, any>} s settings
 * @returns {string} HTML
 */
function legalSectionHtml(s) {
  const on = String(s.guest_customers ?? 0) === '1';
  /**
   * One text field, prefilled with the sample as long as nothing is saved.
   * @param {string} id ID of the field
   * @param {string} title label
   * @param {string} value stored text
   * @param {string} example example text
   * @param {number} rows rows
   * @returns {string} HTML
   */
  const fieldHtml = (id, title, value, example, rows) => `<label class="field full">${title}
    <textarea id="${id}" rows="${rows}" maxlength="${LEGAL_MAX_CHARS}" data-css="font-family:inherit">${esc(value.trim() ? value : example)}</textarea></label>`;
  return `<div class="section-title" data-css="margin-top:12px"><span>Gäste sind auch Kunden</span></div>
    <label class="feat-row" id="legal-row"><span class="grow"><b>Gäste sind auch Kunden (geschäftlich)</b>
      <div class="line2 small muted">Aus: Du nutzt den Gast-Zugang nur für Freunde. An: Du druckst für Kunden. Dann brauchst du ein Impressum und eine Datenschutzerklärung, und der
        Gast-Zugang zeigt beide öffentlich (Links unter der Anmeldung).</div></span>${grpSwitchHtml('legal_customers', on, 'id="legal-customers"')}</label>
    ${on ? `<div id="legal-fields">${legalHintHtml(s)}<div class="form-grid">
      ${fieldHtml('legal-imprint', 'Impressum', String(s.guest_imprint || ''), LEGAL_EXAMPLE_IMPRESSUM, LEGAL_ROWS_IMPRESSUM)}
      ${fieldHtml('legal-privacy', 'Datenschutzerklärung', String(s.guest_privacy_policy || ''), LEGAL_EXAMPLE_PRIVACY, LEGAL_ROWS_PRIVACY)}</div>
      <p class="small muted" data-css="margin:4px 0 0">Das sind Beispieltexte mit Platzhaltern, keine Rechtsberatung. Lass den Text prüfen, bevor du ihn nutzt.
        Höchstens ${LEGAL_MAX_CHARS} Zeichen je Text, Zeilenumbrüche bleiben erhalten, HTML wird nicht angezeigt.</p>
      <button type="button" class="btn sm" id="legal-save">Texte speichern</button></div>` : ''}`;
}
