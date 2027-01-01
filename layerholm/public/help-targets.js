'use strict';
/*
 * Layerholm – the search leads straight to a switch or a button, not only to a page or a question.
 * Provides: helpTargetList, helpTargetHitsHtml.
 * Depends on: help.js (helpRank), feature-switches.js (feat, routeOff, viewerOnly, FEAT_INFOS, featTitle), basics.js (isAdmin, esc), search-words.js.
 */
// Prefix: helpTarget – global names of this file are called helpTarget… (tools/global-names.mjs checks this)

/** Switches that have their own place in the settings; all others stand in the feature list. */
const helpTargetSwitchGroup = { power_button: 'power', emergency_stop: 'power' };

/** Buttons the search can lead to: [title, note, search words, address, may see it]. @type {[string, string, string, string, () => boolean][]} */
const helpTargetButtons = [
  ['Neue Rolle anlegen', 'Knopf im Lager', 'rolle spule neu neue anlegen hinzufügen eintragen filament restgewicht', '#stock?f=add-single', () => !viewerOnly()],
  ['Updates suchen', 'Knopf „Jetzt prüfen“ auf Status', 'updates update version neue status aktualisieren suchen', '#status?t=updates&f=st-update-check',
    () => isAdmin()],
  ['Alle Drucker ausschalten (Notfall)', 'Knopf auf der Seite Drucker', 'notfallknopf notaus not-aus alle drucker aus steckdose',
    '#printer?t=live&f=b-emergency-stop', () => feat('emergency_stop') && !viewerOnly()],
  ['Drucker aus- oder einschalten', 'Knopf auf der Seite Drucker', 'steckdose ausschalten einschalten strom vom handy', '#printer?t=live&f=ppow-box',
    () => feat('power_button') && isAdmin()],
  ['Düse wechseln', 'Knopf auf der Seite Drucker', 'düse düsen duese nozzle hotend wechseln', '#printer?t=live&f=nozzle-swap',
    () => !routeOff('nozzles') && !viewerOnly()],
  ['Strompreis eintragen', 'Feld unter Strom & Steckdosen', 'strompreis stromkosten strom kwh preis kosten', '#settings?g=power&f=power_price', () => isAdmin()],
  ['Platz im Lager', 'Lager › Werkzeuge', 'platz lagerplatz fächer voll frei', '#stock?do=space', () => true],
  ['QR-Codes drucken', 'Lager › Werkzeuge', 'qr qr-code code deckel aufkleber werkzeuge', '#stock?do=caps', () => !viewerOnly()],
  ['Farbmischer', 'Lager › Werkzeuge', 'farbe mischen farbmischer werkzeuge', '#stock?do=mix', () => feat('color_mixer')],
  ['Mehrere Rollen auswählen', 'Lager › Werkzeuge', 'auswählen markieren mehrfach sammeln umlagern werkzeuge', '#stock?do=select',
    () => feat('bulk_actions') && !viewerOnly()],
  ['Preise für die Berechnung', 'Karte in den Einstellungen', 'druckkosten strompreis marge verbrauchsmaterial anteil am druckerpreis abschreibung', '#settings?g=costs&f=set-form',
    () => isAdmin()],
  ['Hell oder Dunkel einstellen', 'Einstellungen › Darstellung', 'darstellung hell helles dunkel dunkles dunkelmodus dark mode darkmode nachtmodus theme design aussehen',
    '#settings?g=display&f=theme', () => true],
  ['Datensicherung & Export', 'Bereich in den Einstellungen', 'sicherung sichern daten backup export exportieren excel csv zurückspielen wiederherstellen kopie nas',
    '#settings?g=backup', () => isAdmin()],
  ['Passwort und Konto', 'Einstellungen › Konto', 'passwort kennwort abmelden ausloggen anmelden benutzer konto nutzer name ändern', '#settings?g=account', () => true],
  ['Lagerort anlegen', 'Einstellungen › Lager', 'lagerort lagerorte regal schrank kiste fach neu neuen anlegen hinzufügen', '#settings?g=stock&f=loc-add',
    () => isAdmin()],
  ['Kaufbeleg eintragen, Combo-Preis aufteilen', 'Knopf in der Karte des Druckers',
    'combo kombi bundle kaufbeleg kaufpreis rechnung quittung garantie drucker ams preis aufteilen', '#settings?g=printer&f=purchase-receipt',
    () => isAdmin() && feat('purchase_receipts')],
  ['Drucker anlegen oder ändern', 'Einstellungen › Drucker', 'drucker hinzufügen anlegen einrichten verbinden neu neuen löschen entfernen name ändern',
    '#settings?g=printer', () => isAdmin()],
  ['Absender und Steuernummer', 'Einstellungen › Rechnungen & Angebote', 'absender steuernummer mehrwertsteuer umsatzsteuer bankdaten iban kleinunternehmer',
    '#settings?g=invoice', () => isAdmin() && feat('invoicing')],
  ['Zeit und Zeitzone', 'Einstellungen › Zeitzone', 'zeit uhrzeit zeitzone umstellen datum', '#settings?g=time', () => isAdmin()],
];

/**
 * Everything the search may lead to for this account, with its index texts.
 * @returns {{ go: string, icon: string, title: string, sub: string, t: string, s: string }[]}
 */
function helpTargetList() {
  const buttons = helpTargetButtons.filter(([, , , , may]) => may()).map(([title, sub, words, go]) => ({ go, icon: 'go', title, sub, words }));
  const switches = !isAdmin() ? [] : FEAT_INFOS.map(helpTargetSwitch);
  return [...buttons, ...switches].map((x) => ({ ...x, t: searchHaystack(x.title), s: searchHaystack(`${x.title} ${x.words}`) }));
}

/** The switch of one feature as a target. @param {{ key: string, title: string }} f @returns {{ go: string, icon: string, title: string, sub: string, words: string }} */
function helpTargetSwitch(f) {
  const words = `${f.title} ${SEARCH_WORDS[f.key] || ''} schalter einschalten ausschalten`;
  return { go: jumpTarget(helpTargetSwitchGroup[f.key] || 'features', `f_${f.key}`), icon: 'switch', title: featTitle(f.key),
    sub: feat(f.key) ? 'Schalter: an' : 'Schalter: aus', words };
}

const HELP_TARGET_MAX_HITS = 4;

/** Words of an everyday sentence that name no place ("Sicherung machen", "dunkle Ansicht"), stemmed like the words of a search. */
const helpTargetSoft = () => new Set(helpQueryWords(['machen mache erstellen anfertigen durchführen einstellen stellen umstellen ändern anpassen wechseln setzen',
  'aktivieren einschalten anschalten ausschalten öffnen anzeigen finden suchen wählen auswählen nutzen benutzen starten holen bekommen festlegen angeben',
  'eintragen erfassen anlegen hinzufügen bearbeiten speichern sehen möchte will neu neue neuen neuer neues ansicht modus optik seite funktion knopf einstellung'].join(' ')));

/**
 * The targets for the words of a search: all words first, then without those that name no place.
 * @param {string[]} words
 * @returns {ReturnType<typeof helpTargetList>}
 */
function helpTargetRank(words) {
  const list = helpTargetList(), strict = helpRank(list, words, words.length);
  if (strict.length) return strict;
  const soft = helpTargetSoft(), named = words.filter((w) => !soft.has(w));
  return named.length && named.length < words.length ? helpRank(list, named, named.length) : [];
}

/**
 * Tiles of the targets that match all words of a search, also while the rest of the search only matched some of them.
 * @param {{ words: string[], loose: boolean }} result
 * @returns {string} HTML
 */
function helpTargetHitsHtml(result) {
  const hits = helpTargetRank(result.words).slice(0, HELP_TARGET_MAX_HITS);
  if (!hits.length) return '';
  return `<div class="menu-group-title">Direkt zum Knopf oder Schalter</div><div class="menu-grid">${hits.map((x) =>
    `<a class="card menu-tile" href="${x.go}"><span class="mt-i">${iconHtml(x.icon)}</span>` +
      `<b>${esc(x.title)}</b><span class="muted small">${esc(x.sub)}</span></a>`).join('')}</div>`;
}
