'use strict';
// Prefix: privacy
// Privacy notice of the gateway, one wording for three places: short version (collapsible) on login and invitation, whole page under /privacy.
// The values (workshop, contact, deadlines) come from /api/auth/info; if one is missing, the fallback applies. All texts as textContent, never as HTML.
// Wording: paragraphs 1 to 8 of the agreed privacy text. Not legal advice; the text deliberately does not name the legal basis.
const PRIVACY_DELETE_DAYS = 30;
const PRIVACY_IP_DAYS = 7;
const PRIVACY_BACKUP_MONTHS = 13;
const PRIVACY_PAGE = '/privacy';

/** Build an element with text. @param {string} day @param {string} [text] @returns {HTMLElement} */
function privacyEl(day, text) {
  const e = document.createElement(day);
  if (text) e.textContent = text;
  return e;
}

/** Build a list. @param {string[]} points @returns {HTMLElement} */
function privacyList(points) {
  const ul = privacyEl('ul');
  for (const p of points) ul.append(privacyEl('li', p));
  return ul;
}

/**
 * Paragraph 1: who is responsible.
 * @param {any} i response of /api/auth/info
 * @returns {HTMLElement[]}
 */
function privacyResponsible(i) {
  const who = i.workshop ? String(i.workshop) : 'die Person, die dich eingeladen hat';
  if (i.contact) return [privacyEl('p', `Verantwortlich ist ${who}. Kontakt für Datenschutzfragen: ${i.contact}.`)];
  return [privacyEl('p', `Verantwortlich ist ${who}.`),
    privacyEl('p', 'Die Kontaktdaten fehlen auf dieser Seite. Frag die Person, die dir den Einladungslink gegeben hat.')];
}

/** Paragraph 2: what the gateway stores. @param {any} i Response of /api/auth/info @returns {HTMLElement[]} */
function privacyStores(i) {
  return [privacyEl('p', 'Der Gast-Zugang ist diese Seite: Hier tauschst du mit der Werkstatt Wünsche aus. Je nach Einrichtung erreichst du sie nur im Heimnetz '
    + 'der Werkstatt oder auch über das Internet. Sie speichert:'), privacyList([
    'dein Konto: Name, einen Prüfwert deines Passworts (nicht das Passwort), den Schlüssel für die Zwei-Faktor-Anmeldung und Prüfwerte deiner Ersatzcodes, '
      + 'falls du sie einrichtest '
      + '(beides änderst oder entfernst du unter „Mein Konto“), und die Zeit deiner letzten Anmeldung',
    'deine Sitzungen: angemeldet bleibst du außerhalb des Heimnetzes höchstens 12 Stunden, im Heimnetz höchstens 7 Tage',
    'deine Druckwünsche mit allem, was du eingibst: Titel, Link, Notiz, Material, Farbe, Anzahl, Einsatzzweck, Wunschtermin und Abholtermin',
    'deine Nachrichten im Verlauf eines Wunschs',
    'den Grund, den die Werkstatt dir nennt, wenn sie einen Wunsch ablehnt',
    'die Teile-Liste deines Wunschs (Anzahl, Material, Farbe und ob ein Teil schon gedruckt ist), die die Werkstatt pflegt, und den Hinweis, wenn sie etwas daran ändert, '
      + 'mit Datum und einer kurzen Notiz der Werkstatt (freiwillig)',
    'Dateien und Fotos, die du hochlädst (auch Fotos zu einem Wunsch oder einer Nachricht, wenn die Werkstatt das erlaubt), und das Foto vom fertigen Druck, '
      + 'das die Werkstatt dir zeigt. Der Gast-Zugang entfernt aus deinen Fotos Standort, Aufnahmezeit und Kameradaten, bevor er die Fotos speichert.',
    'deine Internetadresse (IP) und die Art des Vorgangs (Anmeldung, Einladung, Fehlversuch). Das dient dem Schutz der Anmeldung. '
      + `Der Gast-Zugang löscht die volle Adresse nach ${Math.min(i.ip_days || PRIVACY_IP_DAYS, PRIVACY_IP_DAYS)} ${guestPlural(i.ip_days, 'Tag', 'Tagen')}.`])];
}

/** Paragraph 3: what for. @returns {HTMLElement[]} */
function privacyPurpose() {
  return [privacyEl('p', 'Die Werkstatt bearbeitet damit deine Wünsche und zeigt dir den Stand. Es gibt keine Werbung und keine Auswertung. '
    + 'Die Seite lädt nichts von fremden Servern. Ein Cookie dient nur der Anmeldung. Einen angefangenen Wunsch merkt sich dein Browser auf diesem Gerät '
    + '(nur Text, keine Dateien), höchstens 30 Tage. Abmelden oder Absenden löscht ihn.'),
  privacyEl('p', 'Die Werkstatt-App holt deine Wünsche, Nachrichten und Dateien vom Gast-Zugang ab und speichert sie dort weiter. In ihre Meldungen '
    + 'setzt die App deinen Namen nicht ein. Der Titel deines Wunschs kann darin vorkommen.'),
  privacyEl('p', 'Hat die Werkstatt Meldungen über Telegram, ntfy, E-Mail oder eigene Adressen (Webhooks) eingeschaltet, laufen sie über diese '
    + 'Benachrichtigungsdienste. Die sehen den Text der Meldung.')];
}

/** Paragraph 4: how long. @param {any} i @returns {HTMLElement[]} */
function privacyDuration(i) {
  const days = i.delete_days || PRIVACY_DELETE_DAYS;
  return [privacyList([
    'Sitzungen: bis zum Ablauf (siehe oben)',
    `Internetadressen: ${Math.min(i.ip_days || PRIVACY_IP_DAYS, PRIVACY_IP_DAYS)} ${guestPlural(i.ip_days, 'Tag', 'Tage')}, dann löscht der Gast-Zugang sie`,
    'Hochgeladene Dateien und Fotos, die du keinem Wunsch zuordnest: 24 Stunden',
    'Dateien, die die Werkstatt nicht abholt: 7 Tage',
    `Abgeschlossene Wünsche (abgeholt, abgelehnt, zurückgezogen) samt Nachrichten: ${days} ${guestPlural(days, 'Tag', 'Tage')} nach Abschluss im Gast-Zugang. `
      + 'In der App bleiben sie bei der Werkstatt, bis du oder die Werkstatt sie löscht.',
    `Konten mit Ablaufdatum und nicht genutzte Einladungen: ${days} ${guestPlural(days,
        'Tag', 'Tage')} nach Ablauf. Dann löscht die App auch deine Daten bei sich (siehe Löschen).`,
    'Konten ohne Ablaufdatum: bis du sie löschst oder die Werkstatt sie löscht'])];
}

/** Paragraph 5: where copies still exist. @param {any} i Response of /api/auth/info @returns {HTMLElement[]} */
function privacyCopies(i) {
  const monthList = i.backup_months || PRIVACY_BACKUP_MONTHS;
  return [privacyEl('p', `Die Werkstatt sichert ihre Daten regelmäßig, auch auf ein eigenes NAS. `
    + `Sicherungen bleiben bis zu rund ${monthList} ${guestPlural(monthList, 'Monat', 'Monate')}, die Kopie auf dem NAS eingeschlossen. `
    + 'Eine Sicherung enthält deine Daten aus der Zeit, in der sie entstand. Dazu kommen Kopien vor Updates und vor dem Zurückspielen einer Sicherung: '
    + 'die letzten drei Stände „vorher“ (ohne Zeitgrenze, nur der Zahl nach begrenzt), die beiden letzten Update-Stände und Kopien vor einem Rückweg auf die alte Fassung. '
    + 'Update- und Rückweg-Kopien löscht die App spätestens nach 90 Tagen.'),
  privacyEl('p', 'Die Werkstatt führt eine Löschliste, damit gelöschte Gäste gelöscht bleiben. Sie enthält nur eine Nummer und einen Prüfwert deines Namens, '
    + 'nie den Namen selbst. Ein Zurückspielen einer Sicherung holt gelöschte Gäste und ihre Daten nicht zurück: Die App gleicht danach mit der Löschliste ab '
    + 'und löscht sie erneut.'),
  privacyEl('p', 'Das Protokoll der App enthält Internetadressen nur gekürzt (die letzte Stelle fehlt) und bleibt bis zu 90 Tage. '
    + 'Zeilen mit deinem Namen löscht die Werkstatt, wenn du dein Konto löschst.'),
  privacyEl('p', 'Ist der Gast-Zugang aus dem Internet erreichbar, sehen Dienste dazwischen einen Teil deiner Daten:'),
  privacyList(['der Reverse-Proxy, der die Verbindung annimmt und beim Betreiber läuft: Er sieht deine Internetadresse und kann sie in eigenen Protokollen führen',
    'der DynDNS-Anbieter, der die Adresse der Werkstatt auflöst: Er sieht die öffentliche Internetadresse der Werkstatt, nicht deine',
    'die Zertifizierungsstelle, die das Zertifikat für die Adresse ausstellt (zum Beispiel Let\'s Encrypt): '
      + 'Sie sieht den Namen der Adresse. Zertifikate sind öffentlich protokolliert']),
  privacyEl('p', 'Dauer und Umfang dieser Protokolle bestimmt die Person, die die Werkstatt betreibt. Frag dort nach.'),
  privacyEl('p', 'Auch das Journal des Gast-Zugangs, ein Betriebsprotokoll auf dem Rechner der Werkstatt, hat eine Zeile je Vorgang, '
    + 'mit gekürzter Internetadresse (die letzte Stelle fehlt) und deiner Kontonummer, '
    + 'ohne Namen. Die Frist von 7 Tagen gilt für die volle Adresse im Gast-Zugang, nicht für dieses Journal. '
    + 'Wie lange es bleibt, bestimmt die Person, die die Werkstatt betreibt.')];
}

/** Paragraph 6: deletion. @param {any} i @returns {HTMLElement[]} */
function privacyDelete(i) {
  if (i.app_deletes === false) {
    return [privacyEl('p', 'Du kannst dein Konto jederzeit selbst löschen. Das löscht nur dein Konto im Gast-Zugang, dazu deine Wünsche, Nachrichten und Dateien dort. '
      + 'Was die Werkstatt-App schon abgeholt hat, bleibt in der App. Bitte die Werkstatt, es zu löschen.')];
  }
  return [privacyEl('p', 'Du kannst dein Konto jederzeit selbst löschen: nach der Anmeldung unter „Mein Konto“. Löschst du dein Konto, löscht die Werkstatt alles von dir: '
    + 'Konto, Sitzungen, Einladungen, alle Wünsche (auch angenommene) mit Nachrichten, Links, Antworten, Terminen und Abholung, Fotos, Dateien, '
    + 'noch nicht gedruckte Einträge in der Warteschlange, Protokollzeilen mit deinem Namen und das Anmeldeprotokoll deines Kontos. '
    + 'Eigene Notizen der Werkstatt, in denen dein Name vorkommt, muss die Werkstatt selbst ändern. '
    + 'Der Gast-Zugang löscht seinen Teil sofort, die Werkstatt-App folgt gleich danach. Die Datenbanken überschreiben Gelöschtes.'),
  privacyEl('p', 'Was die Werkstatt schon gedruckt hat, bleibt in ihrer eigenen Übersicht ohne deinen Namen und ohne deine Dateien '
    + '(nur Datum, Dauer, Kosten und Verbrauch). Steht dein Name auf einer Rechnung, bleibt er dort, weil die Werkstatt Geschäftsunterlagen aufbewahrt. '
    + 'Schreibt die Werkstatt deinen Namen selbst in Notizen oder legt sie von Hand Projekte '
    + 'unter deinem Namen an, bleibt das stehen, weil die App nichts nach Namen verknüpft. Druckt sie deine Datei außerhalb eines Projekts, '
    + 'kann der Dateiname in diesem Druck stehen bleiben, weil die App ihn nicht sicher deinem Wunsch zuordnen kann. Meldungen, die sie schon verschickt hat '
    + '(zum Beispiel per Telegram oder Mail), lassen sich nicht zurückholen.'),
  privacyEl('p', 'In der Löschliste der App steht nie dein Name, nur eine Nummer und ein Prüfwert. '
    + 'Eine Löschung, die wegen der Grenze von drei je Stunde warten muss, '
    + 'trägt deinen Namen, bis die App sie ausführt. Die verschlüsselte Kopie deines Kontos in der App enthält ihn bis zur Löschung. '
    + 'Ein Zurückspielen einer alten Sicherung holt dich und deine Daten nicht zurück: Die App löscht dein Konto danach erneut. '
    + 'Aus Sicherheitsgründen nimmt die App höchstens drei Selbstlöschungen je Stunde an. Eine weitere Löschung dauert dann länger. '
    + 'Im Gast-Zugang ist dein Konto trotzdem sofort weg.'),
  privacyEl('p', 'Löscht der Gast-Zugang dein abgelaufenes Konto, löscht die App deine Daten auf dieselbe Weise.'),
  ...privacyDeleteDeadlines()];
}

/** Paragraph 6, end: short-lived leftovers, database journal, backups. @returns {HTMLElement[]} */
function privacyDeleteDeadlines() {
  return [privacyEl('p', 'Kurzlebige Zähler (Kontingente, Hinweise) bleiben bis zum Ende des Tages, das Aufräumen alle sechs Stunden entfernt sie danach. '
    + 'Ereignisse ohne Namen (Kontonummer, Wunschnummern) bleiben bis zu 30 Tage nach der Übernahme durch die App.'),
  privacyEl('p', 'Die Datenbanken merken sich Änderungen kurz in einer Zwischendatei. Nach einer Löschung leeren Gast-Zugang und App diese Datei sofort. '
    + 'Spuren auf der Festplatte selbst entfernt das nicht; dagegen hilft nur eine verschlüsselte Platte. '
    + 'Alte Sicherungen (siehe „Wo noch Kopien liegen“) behalten deine Daten bis zum Ende ihrer Aufbewahrung.')];
}

/** Paragraph 7: rights. @returns {HTMLElement[]} */
function privacyRights() {
  return [privacyEl('p', 'Du kannst von der Werkstatt Auskunft über deine Daten verlangen, falsche Angaben berichtigen lassen, die Löschung oder Einschränkung verlangen, '
    + 'der Verarbeitung widersprechen und deine Daten in einem gängigen Format erhalten. Die Auskunft umfasst den Gast-Zugang und die App. '
    + 'Schreib dazu an den Kontakt aus dem ersten Absatz.'),
  privacyEl('p', 'Du kannst dich außerdem bei der Datenschutz-Aufsichtsbehörde deines Bundeslands beschweren.')];
}

/** Paragraph 8: operation. @returns {HTMLElement[]} */
function privacyOperation() {
  return [privacyEl('p', 'Der Gast-Zugang läuft auf einem Gerät der Werkstatt. Er ist Teil der Open-Source-Software Layerholm. Wer den Gast-Zugang betreibt, '
    + 'ist für die Daten verantwortlich, nicht der Autor der Software.')];
}

/**
 * Short version (paragraphs 1, 2, 3 and deletion) to expand, with a link to the whole page.
 * @param {any} i response of /api/auth/info
 * @param {string} [cssClass] Class of the wrapper
 * @returns {HTMLElement}
 */
function privacyShort(i, cssClass = 'privacy') {
  const d = privacyEl('details');
  d.className = cssClass;
  d.append(privacyEl('summary', 'Datenschutz: was wird gespeichert?'), ...privacyResponsible(i), ...privacyStores(i), ...privacyPurpose(), ...privacyDelete(i),
    ...privacyShortCopies(i));
  const a = /** @type {HTMLAnchorElement} */ (privacyEl('a', 'Ganzer Datenschutzhinweis'));
  a.href = PRIVACY_PAGE;
  a.className = 'privacy-full';
  const p = privacyEl('p');
  p.append(a);
  d.append(p);
  return d;
}

/**
 * Short version, retention and copies in one sentence (k12d3-6): the full text has them in paragraphs 4 and 5.
 * @param {any} i response of /api/auth/info
 * @returns {HTMLElement[]}
 */
function privacyShortCopies(i) {
  const months = i.backup_months || PRIVACY_BACKUP_MONTHS;
  return [privacyEl('p', 'Wie lange und wo Kopien liegen: Fristen für deine Daten und Kopien stehen im ganzen Hinweis. '
    + `In Sicherungen der Werkstatt kann es bis zu rund ${months} ${guestPlural(months, 'Monat', 'Monate')} nachwirken; `
    + 'eine Löschliste sorgt dafür, dass Gelöschtes nach dem Zurückspielen nicht wiederkommt.')];
}

/**
 * All eight paragraphs with headings into a container (page /privacy), above them a list of links that jump to the headings.
 * @param {HTMLElement} target
 * @param {any} i response of /api/auth/info
 * @returns {void}
 */
function privacyFull(target, i) {
  /** @type {Array<[string, HTMLElement[]]>} */
  const parts = [['Wer ist verantwortlich?', privacyResponsible(i)], ['Was der Gast-Zugang speichert', privacyStores(i)],
    ['Wozu', privacyPurpose()], ['Wie lange', privacyDuration(i)],
    ['Wo noch Kopien liegen', privacyCopies(i)], ['Löschen: was passiert', privacyDelete(i)], ['Deine Rechte', privacyRights()], ['Betrieb dieser Seite', privacyOperation()]];
  const nav = privacyEl('nav'), list = privacyEl('ul');
  nav.className = 'privacy-jump';
  nav.setAttribute('aria-label', 'Abschnitte');
  nav.append(list);
  target.append(nav);
  parts.forEach(([title, content], k) => {
    const heading = privacyEl('h2', title), item = privacyEl('li'), link = /** @type {HTMLAnchorElement} */ (privacyEl('a', title));
    heading.id = `part-${k + 1}`;
    link.href = `#${heading.id}`;
    item.append(link);
    list.append(item);
    target.append(heading, ...content);
  });
}

/**
 * Links to the workshop's imprint and privacy statement, only if the app reported the guests-are-also-customers option.
 * @param {any} i response of /api/auth/info
 * @returns {HTMLElement|null} Footer or null
 */
function privacyFooter(i) {
  if (!i || !i.customers) return null;
  const nav = privacyEl('nav');
  nav.className = 'legal-footer';
  nav.setAttribute('aria-label', 'Rechtliches');
  for (const [target, title] of [['/imprint', 'Impressum'], ['/privacy-statement', 'Datenschutzerklärung']]) {
    const a = /** @type {HTMLAnchorElement} */ (privacyEl('a', title));
    a.href = target;
    nav.append(a);
  }
  return nav;
}

/**
 * Short version of the privacy notice, in customer mode with the links in the footer below.
 * @param {any} i response of /api/auth/info
 * @returns {HTMLElement}
 */
function privacyWithFooter(i) {
  const short = privacyShort(i);
  const footer = privacyFooter(i);
  if (!footer) return short;
  const wrapper = privacyEl('div');
  wrapper.append(short, footer);
  return wrapper;
}
