/* Content of the help page: topics (short guides) and frequent questions.
   Also used for the FAQ chapter of the PDF manual – use plain HTML only.
   HELP_DATA stays a global value (help.js and the PDF generation read it). The topics are here, the frequent questions in
   help-faq-1.js and help-faq-2.js (each one part of the list, loaded after this file and before help.js; order = order of the questions). */
// Prefix: help – global names of this file are called help… or HELP_… (tools/global-names.mjs checks this)
/**
 * Types of the help: topics and frequent questions.
 * @typedef {{ id: string, icon: string, title: string, go?: string, kw: string, html: string }} HelpTopic
 * @typedef {[group: string, question: string, answerHtml: string, keywords?: string, link?: string]} HelpFaq
 * @type {{ topics: HelpTopic[], faq: HelpFaq[] }}
 */
var HELP_DATA = {
  topics: [
    { id: 'start', icon: 'compass', title: 'Überblick und Bedienung', go: '#stock', kw: 'reiter menü navigation start handy pc startbildschirm app installieren scan knopf',
      html: `<p>Ab Werk liegen unten fünf Reiter: <b>Lager</b> (alle Rollen), <b>AMS/CFS</b> (was in welchem Fach steckt), <b>Drucker</b> (live, Drucke, Verlauf,
        Warteschlange), <b>Einkauf</b> (Einkauf, Wunsch, Unterwegs, Einbuchen) und
        <b>Mehr</b> (alle weiteren Seiten). Mit der Funktion <b>Modell-Bibliothek</b> kommt <b>Modelle</b>
        (Bibliothek, Druckwünsche, Druckarchiv) dazu. Rote Zahlen an einem Reiter zeigen, dass dort etwas zu tun ist. Die Leiste ist frei wählbar: unter
        <b>Einstellungen › Darstellung › Leiste unten anpassen</b> (ohne Admin-Recht: <b>Einstellungen › Mein Konto</b>) bis zu fünf Bereiche und ihre
        Reihenfolge. <b>Mehr</b> bleibt immer der letzte Reiter.</p>
<ul><li>Oben rechts <b>⌖</b> scannt QR-Codes auf Rollen, Deckeln und Fächern und öffnet direkt die Rolle bzw. das Fach.</li>
<li><b>?</b> daneben öffnet diese Hilfe passend zur Seite, auf der du gerade bist.</li>
<li>Am Handy: Adresse öffnen und <i>Zum Startbildschirm hinzufügen</i>, dann startet Layerholm wie eine App.</li>
<li>Was du nicht brauchst, schaltest du unter <b>Einstellungen › Funktionen</b> ab. Es verschwindet aus den Menüs, die Daten bleiben.</li>
<li><b>Mehr › Selten gebraucht › Daten übernehmen</b> führt dich Schritt für Schritt aus Spoolman, Excel, Bambu Handy oder vom Zettel hierher.</li></ul>` },
    { id: 'account', icon: 'customers', title: 'Anmelden und Benutzer', go: '#settings?g=account',
      kw: 'login passwort passkey rechte bereich mein konto benutzer rolle admin werkstatt nur ansehen abmelden konto geräte',
      html: `<p>Jedes Gerät meldet sich einmal mit Name und Passwort an und bleibt ein Jahr angemeldet.</p>
<ul><li><b>Admin</b> darf alles, auch Einstellungen, Benutzer und Sicherungen.</li>
<li><b>Werkstatt</b> darf Lager, Drucke, Einkauf und Ware einbuchen, aber keine Einstellungen. E-Mail-Adressen von Kunden trägt nur ein Admin ein.</li>
<li><b>Nur ansehen</b> sieht Lager, Drucker und Drucke und ändert nichts. Kunden, Rechnungen, Buchhaltung, Verkaufspreise, Kalkulation, Exporte und Bankangaben
  bleiben verborgen, ebenso Adressen, Seriennummern und Kamera-Adressen der Drucker und Namen („für wen“, „verliehen an“).
  Was du laut „Ware einbuchen“, „Unterwegs“ und Ausgaben bezahlt hast, sieht diese Rolle auch nicht; Material- und Druckkosten sind sichtbar.</li>
</ul>
<p>Ein Admin kann je Konto unter <b>Rechte je Bereich</b> einzelne Bereiche erlauben oder sperren.</p>
<p>Gäste haben kein Konto in der App. Du lädst sie über den Gast-Zugang ein, siehe die Seite <b>Gäste</b>.</p>
<p>Nach fünf falschen Passwörtern wartet die Anmeldung (erst 1 Minute, dann länger, höchstens 60 Minuten); im Heimnetz zählt das je Konto und Adresse.</p>
<p>Dein Passwort, die Zwei-Faktor-Anmeldung und Passkeys (Anmelden mit Fingerabdruck, Gesicht oder PIN) stellst du unter <b>Einstellungen › Konto &amp; Benutzer</b>
(ohne Admin-Recht: <b>Mein Konto</b>) ein. Dort legt ein Admin auch Benutzer an und erlaubt oder sperrt je Konto einzelne Bereiche (<b>Rechte je Bereich</b>).</p>` },
    { id: 'stock', icon: 'stock', title: 'Lager und Rollen', go: '#stock',
      kw: 'rolle filament bestand suchen filter alle filter löschen farbe farbfilter profil fehlt slicer-profil mindestbestand ladenhüter neu anlegen spoolmandb ' +
        'datenbank angebrochen verbraucht probe',
      html: `<p>Das Lager zeigt jede Rolle mit Farbe, Hersteller, Material, Rest in Gramm und Ort (Regalfach oder Fach einer Mehrfarb-Einheit).</p>
<ul><li><b>Zahlen oben:</b> Rollen, Kilogramm, Restwert und „knapp oder leer“ (dieselbe Grenze wie beim Hinweis „Rolle fast leer“). Ein Tipp filtert die Liste.
  Rollen ohne Preis zählen nicht zum Restwert; die App nennt ihre Zahl. „Nur ansehen“ sieht keinen Restwert.</li>
<li><b>Filter:</b> Knöpfe für Status, Material und Lagerort, mit Anzahl. Du kannst mehrere wählen; am Handy wischst du durch die Zeile. Gesetzte Filter stehen darunter
  und lassen sich einzeln wegnehmen. Seltene Filter liegen hinter <b>Mehr Filter</b>. Dazu die Suche nach Farbe, Hersteller und Material.</li>
<li><b>Sortieren:</b> nach Farbname, Farbverlauf, wenig Rest zuerst, älteste zuerst, Preis je kg oder zuletzt benutzt. Unbekanntes steht am Ende.</li>
<li><b>Farbe</b> (hinter Mehr Filter, Funktion „Rolle per Farbe suchen“): Farbe wählen, die ähnlichsten Rollen stehen oben; <b>Farbe ✕</b> hebt den Farbfilter auf, <b>✕ Alle
  Filter löschen</b> setzt alle Filter zurück.</li>
<li><b>⚠ Profil fehlt</b> (Funktion „Auf fehlende Slicer-Profile hinweisen“, sobald Profile eingespielt sind): Filter für Sorten ohne Slicer-Profil; die Liste
  vermerkt „kein Profil“ bzw. „Profil fehlt für Düse 0,2“.</li>
<li><b>Neue Rolle:</b> Beim Anlegen „Aus Filament-Datenbank übernehmen“ antippen und z. B. <i>polymaker asa schwarz</i> eingeben. Die App füllt Farbe, Gewicht und Leerspule
  aus.</li>
<li><b>Mindestbestand</b> stellst du je Sorte im Steckbrief ein; fällt eine Sorte darunter, steht oben ein Hinweis.</li>
<li><b>Ladenhüter</b> sind angebrochene Rollen, die lange nicht benutzt wurden.</li>
<li><b>Auswählen</b> (unter „Werkzeuge ▾“): mehrere Rollen anhaken und auf einmal umlagern, als getrocknet oder luftdicht markieren, auf den Einkaufszettel setzen oder
  als verbraucht buchen. Danach ein paar Sekunden lang <b>Rückgängig</b>.</li>
<li><b>Mehr › Lager-Werkzeuge:</b> Reste, Rolle per Farbe suchen, Sorten vergleichen, Aufräumen, Preisentwicklung, verliehene Rollen, Material-Ratgeber.</li>
<li><b>Etikett fotografieren</b> (Funktion „Etikett-Foto“, braucht KI): die KI füllt eine neue Rolle aus dem Foto des Etiketts aus.</li>
<li><b>Weitere Seiten zum Lager:</b> Kleinteile, Sorten &amp; Farben (Farbpalette, Farbmuster, Kalibrierwerte, Filamentprofile), Luftfeuchte (Hygrometer) und
  die Lager-Werkzeuge (Reste, Farbe suchen, Vergleichen, Aufräumen, Preise, Verliehen, Material). Welche du siehst, hängt an den Funktionen.</li></ul>` },
    { id: 'spool', icon: 'labels', title: 'Rollenkarte: wiegen, anbrechen, ins Fach', go: '#stock',
      kw: 'wiegen waage gewicht leerspule anbrechen verbraucht ins ams legen bearbeiten etikett steckbrief verbrauch profil k-wert temperatur',
      html: `<p>Ein Tipp auf eine Rolle (Status, Preis, Kaufdatum)
        oder auf das Symbol <b>⋯</b> rechts in der Zeile öffnet die Rollenkarte. Oben stehen Rest mit Restwert, Verbrauch, Gramm je Woche und wann die Rolle leer ist.
  Darunter liegen <i>Wiegen</i>, <i>Verbrauch abziehen</i> und <i>Verbraucht</i> und ein Diagramm mit jeder Buchung: Ein Tipp auf den Verlauf zeigt Datum,
  Gramm und Grund. Den Rest erledigst du unter <i>Weitere Aktionen</i> und <i>Daten zur Rolle</i> (am Handy zugeklappt):</p>
<ul><li><b>Wiegen:</b> Rolle mit Spule auf die Waage, Wert eintragen. Die App zieht die Leerspule ab.</li>
<li><b>Proben (bis 50 g)</b> haben keine Spule. Beim Anbrechen oder Einlegen fragt die App, ob du die Probe auf eine Leerspule gewickelt hast.
  Mit <i>Ja</i> nimmt sie eine aus dem Leerspulen-Lager und gibt sie zurück, wenn die Probe leer ist. Ändern: <i>Auf Leerspule?</i> in der Rollenkarte.</li>
<li><b>Mit Waage wiegen</b> (im AMS-Menü einer Rolle, nur mit eingerichteter Waage): Leg die Rolle auf, das Ergebnis erscheint von selbst.
  Erst „Als Rest speichern“ trägt den Rest ein.
  Eine neue Rolle gilt danach als „angebrochen“, wenn mehr als 5 % und mehr als 20 g fehlen (bei Rollen bis 50 g: mehr als 5 g).
  Die 2 Minuten im Fenster sind nur eine Frist. Kommt in dieser Zeit kein Gewicht, endet das Wiegen.
  Eine Rolle ohne Chip oder Deckel wiegt die Waage ab Firmware 2.8 (ihrem Programm) von selbst. Mit älterer Firmware tippst du an der Waage auf
  „Rolle wählen“ und wählst dieselbe Rolle. Dafür schaltest du unter <i>Einstellungen › Waage</i> die „Erweiterte Waage (Stufe 2)“ ein.
  Liegt ein Deckel einer anderen Rolle auf der Waage, zählt der Deckel, und die App sagt es dir vorher. <i>Der Fall mit dem fremden Deckel ist an echter Waage ungeprüft.</i>
  ⚠ ${TERMS_UNCHECKED_SCALE_CHIP}</li>
<li><b>Chip oder Deckel an der Waage zuordnen</b> (erweiterte Waage): Wählst du an der Waage eine Rolle und liegt ein Chip oder Deckel auf, der noch zu keiner Rolle gehört,
  ordnet die App ihn dieser Rolle zu, mit denselben Prüfungen wie bei „Deckel zuordnen“.
  Gehört er schon einer anderen Rolle, hängt die App nichts um, und die Waage zeigt „gehört zu …“.</li>
<li><b>Anbrechen:</b> Rolle wird „angebrochen“; danach bietet die App „gleich in die Mehrfarb-Einheit legen“ an. Benutzt du QR-Deckel, fragt sie zuerst nach einem Deckel
  (ein gedruckter Stöpsel mit QR-Code für die Mitte der Rolle). Mit <i>Nicht mehr fragen</i> schaltest du die Frage auf diesem Gerät ab.</li>
<li><b>Rest eintragen:</b> Trägst du bei einer neuen Rolle einen Rest ein, gilt sie nach derselben Regel wie beim Wiegen als angebrochen. Gewicht bis 50 g heißt „Probe“.</li>
<li><b>In die Mehrfarb-Einheit legen:</b> Drucker, Einheit und Fach antippen. Ist das Fach belegt, fragt die App, wohin die alte Rolle kommt.</li>
<li><b>Verbraucht:</b> Die Rolle verschwindet aus Bestand und Fach und steht weiter unter dem Filter <b>Verbraucht</b>. Hat die Inventur
  sie nicht gefunden, heißt sie dort <b>Fehlbestand</b>.</li>
<li><b>Ist eingeschweißt / Ausgepackt:</b> nur bei neuen Rollen: noch in der Folie oder schon ausgepackt.</li>
<li><b>Luftdicht verpackt / Ausgepackt:</b> Rolle liegt im Vakuumbeutel oder in einer dichten Box. Die Zeit fürs Trocknen pausiert.</li>
<li><b>Steckbrief:</b> gilt für die Sorte: Mindestbestand, Temperaturen, Druckplatte, Flow, K-Wert, Profil, Notizen.</li>
<li><b>Farbmischer</b> (Lager › Werkzeuge ▾): Du wählst eine Wunschfarbe, die App schlägt Mischungen aus deinen Rollen vor. Das ist eine Näherung.</li>
<li><b>Foto:</b> Du hältst ein Foto der Rolle fest. Es liegt in der Datenbank, geht mit jeder Sicherung mit
  und verschwindet mit der Rolle. Abschaltbar unter Einstellungen › Funktionen.</li>
<li><b>Verbrauch:</b> welche Drucke von dieser Rolle gezogen haben, wahlweise von allen Rollen der Farbe mit Auswahl je Rolle.</li>
<li><b>Mehr › Selten gebraucht › Waage selbst bauen:</b> Stückliste, Druckteile, Lötplan und Firmware für die Waage mit ESP32.</li></ul>` },
    { id: 'printer', icon: 'printer', title: 'Drucker live', go: '#printer',
      kw: 'drucker verbinden live status fortschritt temperatur kamera lan modus entwicklermodus zugangscode ip seriennummer mehrere drucker emoji grafik ' +
      'creality k2 cfs kamera pause sperren sperre gesperrt',
      html: `<p>Du verbindest jeden Drucker im Heimnetz unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b>: Bambu Lab mit IP-Adresse, Seriennummer und
      LAN-Zugangscode, andere
        Hersteller über
        <b>Klipper (Moonraker)</b>, <b>OctoPrint</b> oder <b>PrusaLink</b> (Feld „Typ / Schnittstelle“). <b>Im Netz suchen</b> findet Bambu Lab, Klipper,
        OctoPrint, PrusaLink und Creality K1/K2 und füllt Art, Adresse und Modell aus. Zugangscode, API-Key oder Passwort trägst du ein. Oben schaltest du
        zwischen den Druckern um. Nur lesen kann die App außerdem Raise3D Pro2 sowie, als Beta, Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X.
        Diese Anbindungen sind ab Werk aus und an keinem echten Gerät geprüft.</p>
<ul><li>Die App zeigt den Druck, Fortschritt, Schicht, Restzeit, Uhrzeit des Endes, Temperaturen, Druckplatte und (mit Mess-Steckdose) die Watt.</li>
<li>Der Verlauf zeigt Start, Pausen mit Grund, Fehler, Ende und „Teil kann runter“.</li>
<li>Auf dem Bett wächst während des Drucks ein Emoji oder eine eigene Grafik (<b>Einstellungen › Darstellung</b>).</li>
<li><b>Hinweise im Druck:</b> In der Warteschlange legst du je Eintrag Hinweise fest, zum Beispiel „bei 40 %: Magnete einlegen“. Die App meldet sie einmal über
  deine Meldekanäle, sobald der Druck so weit ist. Den Drucker steuert sie nicht. Abschaltbar unter Einstellungen › Funktionen.</li>
<li><b>Tab-Titel:</b> Läuft ein Druck, steht vor dem Titel des Browser-Tabs „▶ 42 %“. Das siehst du auch bei einem Tab im Hintergrund.
  Abschaltbar unter Einstellungen › Funktionen.</li>
<li><b>Statuslicht (Funktion, ab Werk aus):</b> Eine WLED-Lampe im Heimnetz zeigt rot bei Fehler, blau beim Druck,
  grün wenn fertig. Die Adresse trägst du unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> ein.</li>
<li><b>Drucker sperren:</b> Unter der Druckerkarte unter „Verwalten“ schreibst du einen Grund auf, zum Beispiel „Düse verstopft“. Die Warteschlange nimmt den Drucker dann nicht und
  schickt ihm keine Datei. Grund und Name sehen alle. „Sperre aufheben“ gibt ihn frei. Abschaltbar unter Einstellungen › Funktionen.</li></ul>
<p><b>Von sich aus steuert die App nichts</b>. Sie liest mit. Gestartet wird wie gewohnt über Bambu Studio, Bambu Handy, PrusaSlicer, Mainsail/Fluidd, OctoPrint,
  PrusaLink oder das Display. Wer möchte, schaltet unter
  <b>Einstellungen › Funktionen</b> die <b>Live-Steuerung</b> (Pause, Abbrechen, Heizen) und das <b>Senden von Dateien</b> (Bambu oder Klipper, OctoPrint, PrusaLink)
    ein, alles auf eigene Gefahr. Pause und das Senden von Dateien sind an keinem echten Drucker erprobt.</p>
<ul><li><b>Creality K1/K2 ohne Root</b>: eigener Typ unter Einstellungen › Drucker & Mehrfarb-Einheiten, nur IP-Adresse nötig, nur lesen. ${TERMS_UNCHECKED}</li>
<li><b>Creality K2, K2 Plus, K2 Pro</b> mit CFS: Typ „Klipper (Moonraker)“, als Modell K2, K2 Plus oder K2 Pro wählen. Die Schritte stehen unter
  „Wie binde ich einen Creality K2 mit CFS ein?“ in den häufigen Fragen.</li>
<li><b>Mehrere Fächer bei Klipper &amp; Creality:</b> MMU (Happy Hare), Toolchanger und Creality CFS erscheinen wie eine Mehrfarb-Einheit.</li>
<li><b>Kamerabild auf der Druckerseite:</b> Der Knopf unter der Zeichnung des Druckers holt ein aktuelles Bild. Je nach Drucker dauert das bis zu einer Minute.
  Das Bild erscheint im gezeichneten Drucker, ein Tipp darauf zeigt es groß. Nach einer Minute kommt deine Druckfigur zurück, und der Knopf ist wieder frei.</li>
<li><b>Kamerabild:</b> Die App holt Bilder von jeder Kamera nur noch in Abständen (Standard mindestens 10 Sekunden) und gemeinsam für alle, die zuschauen.
  Fällt die Kamera aus, pausiert die App den Abruf kurz und wartet dann länger (15 Sekunden, 30, 60 … höchstens 5 Minuten). Das schont vor allem die Kamera der H2C.
  Läuft so eine Pause, steht unter <b>Mehr › Status &amp; Updates</b> eine gelbe Zeile „Kamera …“.
  Abschalten und Abstand ändern: <b>Einstellungen › Drucker &amp; Mehrfarb-Einheiten</b>, „Kamera schonen“.</li>
<li><b>Creality K2 (Original-Firmware):</b> Der Drucker sendet sein Bild nur als Live-Video auf einer eigenen Seite (Port 8000), nicht als Standbild.
  Layerholm erkennt das und zeigt bei „Kamera testen“ den Knopf „Live-Bild öffnen“ statt eines Fehlers.
  Den Knopf gibt es auch auf der Kachel des Druckers im Werkstatt-Tablet und auf der Druckerseite (Reiter „Drucker“).
  Er erscheint, sobald Layerholm weiß, dass der Drucker nur Live-Video sendet, und nur für Konten, die die Druckeradresse sehen dürfen.
  Erkennt Layerholm die Seite nicht, steht unter <b>Mehr › Status &amp; Updates</b> ein Tipp:
  Öffne <code>http://&lt;Drucker&gt;:8000/</code> mit der Adresse deines Druckers im Browser.
  Hilft das nicht, zeichne unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> eine Diagnose auf und schick die Datei an den Entwickler.</li>
<li><b>Zeitraffer</b> (braucht ffmpeg), <b>Notfall-Knopf</b> „Alle Drucker aus“ und <b>Rauch-/Temperaturmelder</b> über Home Assistant: je eigene Funktion, Standard
  aus. ${TERMS_UNCHECKED_EMERGENCY}</li>
<li><b>Mehr › Wandanzeige</b> zeigt alle Drucker groß an der Wand, das <b>Werkstatt-Tablet</b> als Kacheln mit großen Knöpfen.</li></ul>` },
    { id: 'ams', icon: 'ams', title: 'AMS/CFS live und Belegung', go: '#ams',
      kw: 'ams fach slot einlegen wechseln tauschen herausnehmen rest abgleichen trocknen ht pro lite sunlu chip rfid ersatzrolle cfs ins lager einbuchen fremdrolle',
      html: `<p>Zeigt, was in jedem Fach der Mehrfarb-Einheit steckt: Material, Farbe, Rest, Temperatur und Feuchte.
        <b>Live</b> ist, was der Drucker meldet, <b>Liste</b> die Belegung laut App.</p>
<ul><li><b>Rolle antippen:</b> wechseln (neue Rolle wählen, alte zurück ins Lager), Rest anpassen, herausnehmen, bearbeiten.</li>
<li><b>Leeres Fach antippen:</b> Rolle einlegen. Die Rolle muss dafür <b>schon im Lager stehen</b>: erst ins Lager buchen, dann ins Fach legen. Liegt keine freie Rolle
  im Lager, zeigt die App den Hinweis „Die Rolle muss erst ins Lager“ mit dem Knopf <b>Rolle einbuchen</b>.</li>
<li><b>Wechsel von Hand bleibt:</b> Hast du in der App die Rolle gewechselt, legt der Chip-Abgleich die alte nicht wieder zurück. Das gilt, bis der Drucker einen
  anderen oder keinen Chip meldet. Die Ansicht „Live“ übernimmt Änderungen innerhalb weniger Sekunden, ohne dass du die Seite neu lädst.</li>
<li><b>„Rolle aus der Mehrfarb-Einheit genommen?“:</b> Meldet der Drucker ein Fach seit einer Minute leer, die App führt dort aber noch eine Rolle, fragt sie nach. Du antwortest
  „Nein, sie steckt noch drin“ oder „Ja, herausgenommen“ und wählst dann, wohin sie kommt: Lagerort, Trockner oder verbraucht. Bis zu deiner Antwort ändert sich nichts.</li>
<li><b>„Rolle in der Mehrfarb-Einheit erkannt“:</b> Steckt im Fach laut Drucker eine Rolle ohne Chip und die App führt das Fach leer, schlägt sie passende Rollen aus dem Lager vor.
  Fehlt die Rolle noch, legst du sie mit <b>Rolle anlegen</b> (bei Vorschlägen <b>Andere Rolle anlegen</b>) direkt an.
  Die App ordnet erst nach deinem Tipp zu. „Nicht übernehmen“ merkt sich die App, bis der Drucker etwas anderes meldet.
  Beide Rückfragen kommen auf den Seiten „AMS / CFS“ und „Drucker“, nicht als Nachricht; abschalten
  unter <b>Einstellungen › Funktionen</b> („Mehrfarb-Einheit: Belegung vom Drucker übernehmen“).</li>
<li><b>Herausnehmen:</b> „Danach gleich eine neue Rolle in dieses Fach legen“ ist angehakt, dann kommt direkt die Auswahl.</li>
<li><b>Rot markiert</b> = Ein Fach ist bei Drucker und App verschieden belegt (leer oder voll, anderes Material).
  Weicht nur der Rest ab, wählst du „App-Wert behalten“ oder „AMS-Wert übernehmen“.</li>
<li><b>Bambu-Rollen</b> werden am Chip erkannt und wandern beim Umstecken automatisch mit.</li>
<li><b>Ersatzrolle:</b> Wechselt der Drucker mitten im Druck auf eine Rolle gleicher Sorte oder tauschst du die Rolle nach einer Pause, teilt die App den Verbrauch auf.
  Änderst du ohne Pause nur die Zuordnung im Fach, zählt der ganze Druck für die neue Rolle.</li>
<li><b>Umlegen:</b> Steckt dieselbe Sorte schon in einem anderen Fach (z. B. zum Vortrocknen im AMS HT), bietet das Fach-Menü „Rolle aus … hierher
  umlegen“. Mit „Rückgängig“ kommen beide Rollen an ihren alten Platz.</li>
<li><b>Trocknen:</b> Nach dem Trocknen in der Mehrfarb-Einheit trägt die App nur die Rollen als getrocknet ein, die fast die ganze Zeit (mindestens 90 %) im Fach lagen. Später
  eingelegte stehen in der Meldung mit dem Grund, sie werden nicht eingetragen. Das gilt für Trocknungen ab 20 Minuten.</li></ul>
<p>Die App legt die AMS an, sobald ein Bambu-Drucker sie meldet (Typ und Fächer vom Drucker, Meldung „🧩 AMS erkannt“)
  und benennt sie wie Bambu Studio mit A, B, C. Die gezeichnete Variante (AMS 2 Pro,
  HT, lite, mit Sunlu-Haube …) und den Namen änderst du unter <b>Einstellungen › Drucker &amp; Mehrfarb-Einheiten</b>.</p>
<p><b>Bambu mit zwei Düsen:</b> In der Zeichnung stehen die Einheiten nach Düse sortiert. Am breiten Bildschirm siehst du die der linken Düse links, die
  der rechten rechts und den Druckkopf in der Mitte. Am Handy stehen sie untereinander, die rechte Düse oben. Eine Filamentweiche erkennt die App selbst.
  Du kannst sie auch unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten › Filamentweiche</b> fest einstellen.</p>` },
    { id: 'prints', icon: 'file', title: 'Drucke erfassen und Verlauf', go: '#printer',
      kw: 'druck erfassen buchen abziehen verbrauch bewerten fehldruck mängel teilweise abbruch kosten verlauf privat verkauf 3mf gcode hochladen',
      html: `<p>Im besten Fall passiert alles von selbst:</p>
<ol><li>Druck am Drucker starten, wie immer.</li>
<li>Die App holt die Druckdatei vom Drucker, erkennt die Rollen und bucht den Druck (sie zieht das Filament ab). Reicht eine Rolle nicht, kommt eine Warnung. Bei
  Klipper, OctoPrint und PrusaLink kommen Zeit und Filament aus den Slicer-Angaben im G-Code; die App bucht von der Rolle im Fach „Spule am Drucker“.</li>
<li>Bei Abbruch korrigiert die App auf den erreichten Anteil.</li>
<li>Am Ende kommen Druckzeit, Strom und Kamerabild dazu; der Druck steht zum <b>Bewerten</b> oben im Verlauf (Gut, Mängel, Teilweise, Fehldruck). Die rote
  Zahl am Reiter <b>Verlauf</b> zählt die Drucke, die noch zu bewerten sind.</li></ol>
<p>Konnte die App einen Druck nicht selbst buchen (Rolle fehlt oder ist nicht eindeutig, keine Druckdatei, automatisches Buchen aus …), steht er unter
  <b>Drucker › Druck erfassen</b> oben bei „Vom Drucker“; die Karte nennt den Grund und führt mit einem Knopf dorthin, wo er sich beheben lässt. Die rote
  Zahl am Reiter <b>Druck erfassen</b> zählt diese Drucke.</p>
<p>Bei <b>„Ende nicht gesehen“</b> weiß die App nicht, ob der Druck geklappt hat: Prüf Menge und Ergebnis.
  Bis dahin steht er als „noch nicht bewertet“ da und zählt in keiner Quote.
  Bei Klipper liest die App vorher den Verlauf von Moonraker. Kann sie zwei Drucke mit gleichem Namen nicht
  unterscheiden, bucht sie den zweiten nicht.</p>
<p>Trägst du einen Druck von Hand ein und hast mehrere Drucker, wählst du den Drucker. Vorbelegt ist der zuletzt benutzte. Anteil am Druckerpreis und Strom rechnet
  die App nach dieser Wahl. Im Verlauf kannst du den Drucker eines Drucks nachträglich ändern.</p>
<p><b>Bekannte Grenze:</b> Setzt du am Drucker den Verlauf zurück, kann er die Nummer eines Drucks neu vergeben. Druckst du dann dieselbe Datei noch einmal, während die
  App aus ist, fehlt dieser zweite Druck in zwei Fällen: Er läuft innerhalb von 7 Tagen komplett durch, oder auch das Ende des ersten Drucks fällt in diese Zeit.
  Die App meldet dazu nichts. Erfasse den Druck dann selbst unter <b>Drucker › Druck erfassen</b>.</p>
<p>Mit mehr als einem Drucker zeigt jede Zeile im <b>Verlauf</b> den Drucker, und über die Knöpfe „Alle Drucker“ / je Drucker filterst du die Liste. Der
  Filter bleibt gemerkt und lässt sich als Link öffnen (<i>#printer?t=history&amp;printer=…</i>).</p>
<p>Ohne Drucker-Verbindung: <b>Drucker › Druck erfassen</b>, darunter bei „Selbst erfassen“: eine 3MF-Datei hochladen, eine Datei aus dem Druckordner wählen oder alles von
  Hand eintragen. Mengen gehen wie Beträge („1.000“ = 1000 g); höchstens 20 kg je Rolle, 10 000 Kleinteile, Name bis 200 Zeichen. Zweimal
  dasselbe kurz hintereinander abgeschickt (Doppelklick) bucht nur einmal; der zweite Versuch meldet „schon gebucht“.</p>
<p><b>Für Druckwunsch</b> (mit angenommenen Wünschen von Gästen): beim Erfassen oder später im <b>Verlauf</b> (Druck antippen) wählen. Der Druck kommt ins
  <b>Projekt des Wunsches</b>: ein Wunsch darf aus mehreren Drucken bestehen, auch Fehldrucke zählen mit. Am Wunsch steht dann, was er <b>bisher gekostet</b>
  hat, auch wenn der Gast nichts zahlt. Als gedruckt gilt er mit dem Haken
  <b>„Wunsch ist fertig“</b> (nicht bei einem Fehldruck). Gibst du <b>Teile auf der Platte</b> an, zählt die App
  die guten Teile mit. Sind alle beisammen, braucht es den Haken nicht.</p>
<ul><li><b>Mehr › Auswertung › Druckstatistik:</b> Übersicht eines wählbaren Zeitraums
  (aktueller oder letzter Monat, letzte 6 oder 12 Monate, ein Jahr, ein Monat oder alles; gilt auch für Ausgaben & Verbrauch und die Seite Ausgaben),
  Galerie der fertigen Drucke, Verlauf und Druckprofil je Modell, Drucker im
  Vergleich, Fehldrucke je Sorte, Verbrauch je Person.</li>
<li><b>Sterne:</b> Im Dialog eines Drucks (Verlauf, Druck antippen) vergibst du 1 bis 5 Sterne. Der Verlauf zeigt sie in der Zeile und filtert nach
  <b>Sternen</b> (ab 3, ab 4, 5) und nach <b>Material und Farbe</b> („PETG Weiß“ findet die guten Drucke mit dieser Rolle). Abschaltbar unter Einstellungen › Funktionen.</li>
<li><b>Etikett fürs Teil:</b> QR-Aufkleber fürs fertige Teil, das Papier wählst du vor dem Drucken. Der Scan öffnet den Druck.</li></ul>` },
    { id: 'purchase', icon: 'purchase', title: 'Einkauf, Wunschzettel, Shop-Suche', go: '#purchase',
      kw: 'einkaufszettel wunschzettel wunschpreis preis shop link ean hersteller suchen vergleich versand versandfrei bestellvorschlag projekt amazon',
      html: `<ul><li><b>Einkauf</b> = bald kaufen, <b>Wunsch</b> = „wenn der Preis stimmt“ (mit Wunschpreis). Wichtigkeit von ★★★★★ bis ★.</li>
<li><b>Neu:</b> + Filament / + Zubehör (am Handy zuerst <b>Auf den Einkaufszettel</b> antippen, ebenso für Projekt, Bestellvorschlag und Farb-Alarm).
  Am besten den <b>Herstellerlink</b> eintragen (z. B. polymaker.com); dort steht die EAN. Über sie erkennt die Shop-Suche
  dasselbe Produkt sicher.</li>
<li><b>Set oder einzelne Rolle:</b> Verkauft ein Shop ein Set, trägst du bei „Rollen im Set“ die Zahl der Rollen ein. Layerholm zeigt dann den Preis je Rolle und je Kilo
  und nimmt für deine Menge den günstigsten Gesamtpreis.</li>
<li><b>Shops suchen:</b> findet weitere Shops mit Preis und Versand; „✓ gleiche EAN“ ist sicher dasselbe Produkt, „? prüfen“ erst ansehen.</li>
<li>Die App prüft die Preise im Hintergrund und meldet, wenn ein Preis den Wunschpreis erreicht (hast du „Dein Preis“ ausgefüllt, zählt nur der), günstiger wird oder ein
  Artikel wieder lieferbar ist.</li>
<li><b>Bestellvorschlag:</b> Sorten unter Mindestbestand oder mit Vorrat für weniger als 21 Tage
  (Zahl änderbar unter Einstellungen › Einkauf & Bestellwesen, Feld „Vorlauf“), beim Mindestbestand schon abzüglich Lager, Unterwegs und Zettel.
  Hat eine Sorte oder ein Händler eine eigene <b>Lieferzeit</b>, gilt sie statt dieser Zahl (Sorte: Steckbrief; Händler: Einstellungen › Einkauf & Bestellwesen).
  Ohne Mindestbestand erinnert die App nicht ans Nachkaufen. Ist so eine Sorte aufgebraucht, steht sie 90 Tage lang unten im Fenster.
  Mit <b>Nicht mehr bestellen</b> schlägt die App eine Sorte nicht mehr vor. Unten im Bestellvorschlag holst du sie mit <b>Wieder vorschlagen</b> zurück.</li>
<li><b>Farb-Alarm</b> (nur Admin): Du legst fest, ab wie viel Gramm oder Rollen die App warnt, etwa bei schwarzem PLA unter 500 g.
  Sie zählt über alle Hersteller. Fehlt etwas, steht es im Bestellvorschlag und unter „Wartet auf dich“.</li>
<li><b>Alles zum Einbuchen übernehmen:</b> Beim Buchen streicht Layerholm genau den Eintrag, aus dem die Position stammt. Buchst du weniger, bleibt der Rest auf dem
  Zettel.</li></ul>` },
    { id: 'goods-receipt', icon: 'goods-receipt', title: 'Unterwegs, Ware einbuchen, Bestellmail', go: '#goods-receipt',
      kw: 'wareneingang platzvorschlag lagerort regeln vorschlag buchen bestellung bestellmail mail eml msg zulauf unterwegs geliefert sendung liefertermin garantie rechnung',
      html: `<ul><li><b>Unterwegs:</b> bestellt, aber noch nicht da. Angekommenes abhaken (auch einzeln, z. B. 1 von 3), dann <i>Ist da: Ware einbuchen</i>.</li>
<li><b>Ware einbuchen:</b> Shop, Datum, Positionen mit Menge, Preis und Lagerort. Die App bucht erst mit <b>Buchen</b>. Menge ganze Stück ab 1,
  Preis nicht negativ, Datum höchstens morgen. Bei neuen Rollen schlägt die App einen Lagerort vor (Funktion „Lagerort-Regeln und Platzvorschlag“; die Regeln stellst
    du im Dialog des Lagerorts ein).
    Bucht eine Position mehrere Rollen und der Platz reicht nicht, steht eine Warnung darunter; <i>Auf freie Plätze verteilen</i> teilt die Position auf
    mehrere Plätze auf.
    Rollen, die schon in einer anderen Position desselben Eingangs auf einen Platz gehen, zählt die App mit.
    Eine Position mit Haken „Probe“ kommt in einen Ort
    mit der Regel „Proben“.</li>
<li><b>Bestellmail:</b> Mail als .eml/.msg/.txt wählen oder Text einfügen. Bekannte Shops erkennt die App sofort, andere liest eine KI (optional). Gelb = prüfen.</li>
<li><b>Sendungsverfolgung</b> (Funktion, Standard aus): unter „Unterwegs“ bei „Erwartet am / Sendung“ die Sendungsnummer eintragen; ein Tipp öffnet die Seite des
  Paketdienstes.</li></ul>` },
    { id: 'jobslip', icon: 'clipboard', title: 'Auftragszettel', go: '#projects',
      kw: 'auftragszettel begleitschein laufzettel abhaken schritte gedruckt verpackt versendet abgeholt sendungsnummer versand ausdrucken qr code sammeldruck',
      html: `<p>Je Projekt ein Zettel für eine Bestellung. Schalte ihn unter <b>Einstellungen › Funktionen › „Auftragszettel“</b> ein. Du öffnest ihn im Projekt mit
        <b>Auftragszettel</b>.</p>
<ul><li><b>Was draufsteht:</b> Kunde, Projekt, Termin, die Teile mit Material, Farbe und „x von y gedruckt“, deine Notiz und die Schritte. Preise stehen nicht drauf.</li>
<li><b>Abhaken:</b> Die App zeigt zu jedem Haken Datum und Namen. „Gedruckt“ hakt sie selbst ab, sobald die Stückliste vollständig ist. Setzt du den Haken selbst, bleibt er.</li>
<li><b>Schritte ändern:</b> Die Vorgabe bearbeitest du in den Einstellungen in der Gruppe <b>Auftragszettel</b>. Ein geöffneter Zettel behält seine Schritte, du kannst je
Projekt welche ergänzen.</li>
<li><b>Übergabe:</b> Der Haken „Versendet oder abgeholt“ fragt nach, schließt das Projekt ab und setzt den Druckwunsch auf abgeholt. Nimmst du ihn zurück, ist das Projekt
wieder offen.</li>
<li><b>Versand:</b> Dienst, Sendungsnummer und Datum kannst du eintragen. Die App fragt bei keinem Dienst nach und schickt deinem Kunden nichts.</li>
<li><b>Ausdrucken:</b> <b>Zettel drucken</b> liefert eine A4-Seite mit Kästchen und QR-Code. Wer den Code scannt, muss sich anmelden. Mehrere Zettel druckst du in der
Projektliste mit <b>Auftragszettel drucken</b>. Dort filterst du auch nach „noch zu verpacken“ und „noch zu versenden“. Gezählt werden Projekte, deren Zettel schon
einmal offen war.</li></ul>` },
    { id: 'products', icon: 'products', title: 'Fertige Teile', go: '#products',
      kw: 'fertige teile vorrat lagerdruck vorproduktion markt shop bestand verkaufen reservieren mindestbestand anfangsbestand farbe lagerort umlagern kosten je stück',
      html: `<p>Für alles, was du auf Vorrat druckst (Lagerdruck), etwa für Freunde, den Markt oder deinen Shop. Schalte die Funktion unter
        <b>Einstellungen › Funktionen › „Fertige Teile“</b> ein, dann liegt die Seite unter <b>Lager › Fertige Teile</b>.</p>
<ul><li><b>Produkt anlegen:</b> Name, Farben oder Ausführungen und je Ausführung ein Mindestbestand. Besteht es aus mehreren Teilen (Dose und Deckel), trag die Teile
und die <b>Stück je Produkt</b> ein. Fertige Produkte zählt die App nach dem knappsten Teil.</li>
<li><b>Drucke zuordnen:</b> Beim Erfassen, Bewerten oder Ändern eines Drucks wählst du unter <b>Für den Vorrat</b> Produkt, Farbe, Teil und Stückzahl. Für dieselbe
Datei schlägt die App deine letzte Wahl vor. Mit <b>Diese Datei immer mitzählen</b> (nur bei einer Ausführung) zählt sie auch Drucke, die du nicht selbst erfasst. Hat die Datei
mehrere Platten, zählt nur dieselbe Platte. Kennt die App die Platte nicht, ordnest du den Druck selbst zu.</li>
<li><b>Was zählt:</b> gute Drucke ganz, teilweise gelungene anteilig, Fehldrucke nicht. Unbewertete Drucke warten. Löschst du einen Druck, sinkt der Bestand.</li>
<li><b>Buchen:</b> Anfangsbestand, Reserviert, Verkauft (verkaufst du nicht, steht dort „Weggegeben“),
Eigenbedarf, Verschenkt (nur mit Verkauf), Ausschuss und Korrektur trägst du mit <b>Buchen</b> ein. Unter <b>Verlauf</b>
änderst oder löschst du Buchungen. Am Handy steht <b>Buchen</b> neben der freien Menge; <b>Verlauf</b>, Kosten und Umlagern liegen darunter zum Aufklappen.</li>
<li><b>Kosten je Stück:</b> Die App teilt die Druckkosten durch die guten Stücke und bildet je Ausführung den Durchschnitt. Fehlt eine Angabe, steht dort „unbekannt“.
Unten auf der Seite steht der <b>Wert im Lager</b>. Er ist keine Bewertung für die Steuer. Nimmst du Stücke für ein Projekt, zählen ihre Kosten dort unter
<b>Aus dem Bestand</b>, reservierte Stücke als geplant. Zuerst nimmt ein Projekt die Stücke, die du für dieses Projekt gedruckt hast. Ihre Kosten stehen schon bei
  seinen Drucken und zählen nicht noch einmal. Deine Ausgaben zählen die Druckkosten weiter nur einmal.</li>
<li><b>Lagerorte:</b> Gib im Fenster eines Lagerorts unter <b>Art</b> an, ob dort fertige Teile liegen. Den Ort wählst du beim Zuordnen und Buchen, er ist freiwillig.
<b>Umlagern</b> verschiebt Stücke, <b>Zählen</b> in der Liste der Lagerorte trägt eine Inventur ein.</li>
<li><b>Aus einem Projekt:</b> Im Projektfenster nimmst du mit <b>Aus dem Bestand nehmen</b> Stück für den Kunden.
Nach <b>Rechnung stellen</b> fragt die App, ob reservierte oder passende Stücke aus dem Bestand gehen, nach einem Storno, ob sie zurück sollen. Reserviertes bleibt reserviert.
Ohne deine Antwort bleibt der Bestand, wie er ist. Löschst du das Projekt, werden seine reservierten Stücke frei. „Abgeholt“ ändert ihn nicht.</li></ul>` },
    { id: 'maintenance', icon: 'maintenance', title: 'Wartung', go: '#maintenance',
      kw: 'wartung fällig druckstunden intervall reinigen schmieren fetten protokoll erledigt vorschläge kg filament drucke kosten hms druckermeldung schneidmesser extruder',
      html: `<p>Wartungsaufgaben je Drucker, fällig nach
        <b>Druckstunden</b>, <b>verdrucktem Filament (kg)</b>, <b>Anzahl Drucke</b> und/oder <b>Tagen</b>, was zuerst erreicht ist. Die Zähler führt die App selbst
        aus den erfassten Drucken.</p>
<ul><li>Vorschläge je Modell übernehmen (Richtwerte, im Handbuch prüfen), z. B. Extruder-Zahnräder alle 10 kg, Schneidmesser (Bambu) alle 2000 Drucke.
  Bei Prusa-Druckern steht <b>laut Prusa</b> hinter den Werten aus der Prusa-Anleitung. Deine alten Aufgaben ändern sich erst, wenn du <b>Übernehmen</b> tippst.</li>
<li>✓ Erledigt mit Notiz und <b>Kosten</b> (Ersatzteil, Fett …); die Kosten zählen bei den Kosten je Drucker mit.</li>
<li><b>Druckermeldungen:</b> Meldet ein Bambu-Drucker etwas Wartungsartiges (schmieren, Düse verstopft, Riemen, Schneidmesser, Filter, Trockenmittel), wird die
  passende Aufgabe sofort fällig, mit dem Text des Druckers.</li>
<li>Fällige Aufgaben kommen als Meldung aufs Handy.</li>
<li><b>Anleitung je Aufgabe:</b> ein Link (Hersteller-Wiki, Video), sonst eine Suche in der Hilfe des Herstellers.</li>
<li><b>Ersatzteile</b> aus den Kleinteilen: Bestand sehen, beim Erledigen abbuchen, fehlt es, mit einem Tipp auf den Einkaufszettel.</li>
<li><b>Druckerfehler:</b> Bei einer Bambu-Fehlermeldung (HMS) gibt es einen Link zu den Lösungsschritten im Bambu-Wiki.</li>
<li><b>Lager › Düsen & Hotends:</b> deine Düsen mit Durchmesser und Material, dazu welche gerade im Drucker steckt.</li></ul>` },
    { id: 'queue', icon: 'queue', title: 'Druckordner, Warteschlange, Archiv', go: '#printer?t=queue',
      kw: 'warteschlange planen einplanen netzlaufwerk freigabe samba druckdateien archiv nachdrucken geslicte datei exportieren name abhaken',
      html: `<p>Über den <b>Druckordner</b> kommen geslicte Dateien in die App, zum Einplanen und zum Erfassen ohne Drucker-Verbindung. Zum Drucken selbst brauchst du
        ihn nicht. Unter Linux und Proxmox richtet die Installation dafür ein <b>Netzlaufwerk</b> ein: am PC einmal verbinden (Explorer › Netzlaufwerk verbinden). Bei Home
        Assistant hilft das Samba-Add-on. Unter Windows und Docker liegt der Ordner auf dem Rechner der App; bequemer ist dort der Knopf „Hochladen“.</p>
<p>Darin liegen drei Ordner: <b>Drucke</b> (Dateien vom Drucker, zum Erfassen und alles, was „In den Druckordner“ ablegt),
  <b>Warteschlange</b> (geslicte Dateien hineinlegen = einplanen) und <b>Bibliothek</b> (Modelle hineinlegen = in die Modell-Bibliothek).</p>
<ol><li>Im Slicer slicen und die geslicte Datei in den Druckordner exportieren (Bambu Studio: <i>Geslicte Druckplatte exportieren</i>).</li>
<li>Einplanen: Projekt › + Datei (mit Anzahl) oder Archiv › In die Warteschlange (1 Stück).</li>
<li>Die App zeigt, welcher Drucker die Farben geladen hat und frei ist.</li>
<li>Aus dem Slicer an diesen Drucker schicken.</li>
<li>Die App erkennt den Druck am Namen und hakt ihn danach ab.</li></ol>
<p><b>Drucker fest zuordnen:</b> Am Eintrag der Warteschlange <b>Drucker, Reihenfolge und mehr</b> öffnen und unter einem Drucker auf <b>Hier einplanen</b> tippen.
  Passt er nicht, nennt die App die Gründe
  und fragt nach. <b>Zuordnung lösen</b> gibt den Eintrag wieder frei. Die App plant nur und startet keinen Druck.</p>
<p><b>Archiv:</b> Die App hebt gedruckte Dateien bis zur eingestellten Größe auf (ab Werk 2000 MB); „In den Druckordner“ legt sie dorthin zurück.</p>` },
    { id: 'shop-orders', icon: 'clipboard', title: 'Shop-Bestellungen einlesen', go: '#shop-orders',
      kw: 'shop bestellungen import etsy shopify ebay csv datei einlesen käufer kunden zurücknehmen',
      html: `<p><b>Beta, mit nachgebauten Dateien geprüft, nicht mit einem echten Shop.</b> Schalte die Funktion unter
        <b>Einstellungen › Funktionen › Projekte</b> ein. Das geht, wenn du „Ich verkaufe“ gewählt hast. Du findest sie dann bei den Projekten.</p>
<ul><li><b>Datei:</b> Lade im Shop die Bestellungen als CSV herunter und wähle die Datei. Etsy gibt zwei Dateien aus („Orders“ und „Order Items“). Lade die zweite
  mit „Zweite Etsy-Datei dazuladen“ dazu. Andere Dateien gehen auch, du ordnest dann die Spalten selbst zu.</li>
<li><b>Vorschau:</b> Die App legt erst etwas an, wenn du klickst. Stornierte, erstattete und unbezahlte Bestellungen sind nicht angehakt.</li>
<li><b>Ergebnis:</b> Je Bestellung ein Projekt mit Artikeln, Preis, Kanal und Bestellnummer. Die App druckt nichts, schreibt keine Rechnung und bucht nichts ab.</li>
<li><b>Doppelt:</b> Eine Bestellung, die du schon eingelesen hast, erkennt die App an Shop und Nummer.</li>
<li><b>Käufer:</b> Name, Anschrift, E-Mail, Telefon und Wunschtexte (zum Beispiel eine Gravur) übernimmt die App nur mit Haken, als Kunde. Ohne Haken steht
  im Projekt, dass du im Shop nachsehen sollst. Die Datei speichert sie nicht.</li>
<li><b>Mehrere Shops:</b> Hast du zwei Shops derselben Art, trag je Datei den <b>Namen des Shops</b> ein.</li>
<li><b>Zurücknehmen:</b> Der letzte Import lässt sich zurücknehmen. Geänderte Projekte bleiben.</li></ul>` },
    { id: 'analysis', icon: 'analysis', title: 'Projekte, Ausgaben, Auswertung', go: '#analysis',
      kw: 'projekt kosten auswertung marge verkaufspreis ausgaben verbrauch monat material wo hakt es zubehör garantie kostenrechner',
      html: `<ul><li><b>Projekte</b> bündeln Drucke und rechnen die Kosten zusammen, mit Preisvorschlag (Marge) für Verkaufs-Drucke. Geplante Dateien prüfen, ob das
        Filament reicht.</li>
<li><b>Auswertung:</b> „Ausgaben & Verbrauch“ zeigt Ausgaben, Drucke mit Druckkosten und „Wo hakt es?“, Kosten je Drucker, Filament-Verbrauch,
  Verbraucht nach Material, Reichweite, Filament nach Material und Hersteller und Garantien. Die <b>Druckstatistik</b> zeigt die Druckkosten je Monat
  und vergleicht unter <b>Drucker &amp; Fehldrucke</b> deine Drucker.
  Oben wählst du den Zeitraum (aktueller oder letzter Monat, 6 oder 12 Monate, ein Jahr, ein Monat oder alles); Lagerbestand, Reichweite und Garantien gelten ab heute.</li>
<li><b>Ausgaben:</b> Zubehör und Ersatzteile mit Garantiedatum; mit „Gehört zu Drucker“ einem Drucker zuordnen. Oben derselbe Zeitraum wie in „Ausgaben & Verbrauch“.</li>
<li><b>Kosten je Drucker</b> (in „Ausgaben & Verbrauch“): Anschaffung, Zubehör, Filament, Strom und laufende Kosten pro Druckstunde.</li>
<li><b>Preis ausrechnen</b> (Mehr › Geld): „Schnell rechnen“ zeigt, was ein Druck kostet, bevor du ihn startest.
  „Für ein Projekt (Angebot)“ rechnet den Stückpreis eines Projekts.</li>
<li><b>Stückliste und Liefertermin</b> je Projekt: „7 von 14 Teilen fertig“ und eine Erinnerung, wenn die Zeit knapp wird.</li>
<li><b>Tafel und Kalender</b> (<b>Mehr › Drucken › Tafel &amp; Kalender</b>), Stand-Link für Kunden (Standard aus).</li>
<li><b>Buchhaltung</b> (<b>Mehr › Geld</b>): Rechnungen und Mahnungen, Kunden mit Kundenkarte (Reiter oben: Rechnungen · Mahnungen · Kunden),
  Kalkulation / Angebot und Einnahmen und Ausgaben im Jahr als CSV.</li>
<li><b>Produktfotos im Angebot</b> (Funktion, ab Werk aus): Im Projekt legst du bis zu 6 Fotos mit Beschriftung ab.
  Das Angebot führt sie als Positionen ohne Preis auf.</li></ul>` },
    { id: 'others', icon: 'people', title: 'Drucken für andere: Nur für mich, Freunde, Verkaufen', go: '#settings?g=others',
      kw: 'usage_type druckst du auch für andere nur für mich freunde bekannte verkaufen ich verkaufe angepasst stufe wunsch-link was kostet das unkostenbeitrag ' +
        'fortschritt stand-link übersicht auf einen blick herunterstufen alte rechnungen',
      html: `<p>Unter <b>Einstellungen › Drucken für andere</b> (und als erste Frage der Einrichtung) wählst du, wofür du Layerholm nutzt. Die Wahl schaltet
        die passenden Funktionen auf einmal ein oder aus; einzeln änderst du sie weiter unter <b>Einstellungen › Funktionen</b>; dann steht bei der Wahl
        <b>angepasst</b>. Deine Daten bleiben immer erhalten.</p>
<ul><li><b>Nur für mich</b> (Standard): Lager, Filament, Drucker, Drucke, Kosten je Projekt, Schnell rechnen, Kalkulation, <b>Tafel</b> und <b>Kalender</b>
  und die <b>Startübersicht</b> (Rollen fast leer, letzter Druck mit Kosten, Wartung). Keine Verkaufs-Kacheln, keine Marge
  und keine Steuer.</li>
<li><b>Für Freunde und Bekannte</b>: dazu <b>Druckwünsche</b> und die Seite <b>Gäste</b> (Einladung über den Gast-Zugang), <b>Was kostet das?</b>, <b>Unkostenbeitrag</b> als Notiz,
  Person und <b>Fortschritt</b> (offen → gedruckt → übergeben) am Projekt und der <b>Stand-Link</b> für deine Freunde.</li>
<li><b>Ich verkaufe</b>: dazu Kunden (mit Kundenart), Angebote, Rechnungen, Mahnungen, Marge und Einnahmen/Ausgaben im Jahr.
  Beim ersten Mal fragt die App nach deinem Steuersatz (19 %, 7 %, Kleinunternehmer oder eigener Satz). Du änderst ihn unter Einstellungen › Preise für die Berechnung
  („MwSt. in der Kalkulation“), den Haken für Kleinunternehmer unter Einstellungen › Rechnungen &amp; Angebote. Bist du unsicher, frag deine Steuerberatung.
  Layerholm wird privat und ohne Geschäftstätigkeit bereitgestellt (kostenlos, ohne Spenden, Werbung, bezahlten Support und Datenerhebung). Wer es gewerblich nutzt,
  tut das auf eigenes Risiko; für Rechnungen, Steuern, Datenschutz und die verkauften Teile ist allein der Betreiber verantwortlich. Das ist keine Rechtsberatung
  und keine Zusage eines Haftungsausschlusses. Wählst du „Ich verkaufe“ zum ersten Mal, zeigt die App einmalig einen Hinweis dazu;
  der ganze Text steht in <code>docs/legal/DISCLAIMER.md</code>.</li></ul>
<p>${TERMS_BILLING_BETA}</p>
<p>Wechselst du zu weniger Funktionen, verschwinden nur Seiten und Knöpfe zum Anlegen. Alte Rechnungen bleiben lesbar (Link unter Drucken für andere);
  offene Rechnungen kann ein Admin dort weiter als bezahlt buchen und mahnen.
  Installationen von vor dieser Einstellung behalten ihre Schalter; die Wahl ergibt sich daraus (eine Verkaufsfunktion an → „Ich verkaufe“).</p>` },
    { id: 'sales', icon: 'invoices', title: 'Buchhaltung: Kunden, Rechnungen, Mahnungen', go: '#invoices',
      kw: 'rechnung angebot mahnung kunde kalkulation buchhaltung storno gutschrift zahlung beta verkaufen',
      html: `<p>${TERMS_BILLING_BETA}</p>
<p>Die Seiten findest du unter <b>Mehr › Geld</b>, wenn die Funktion „Angebot, Rechnung und Buchhaltung“ an ist. Bei „Ich verkaufe“ ist sie an.</p>
<ul><li><b>Kunden:</b> Kundenkarte mit Anschrift, Kundenart und Belegen.</li>
<li><b>Kalkulation / Angebot:</b> Preis ausrechnen und als Angebot drucken.</li>
<li><b>Rechnungen:</b> Rechnungsausgangsbuch mit Zahlungen, Storno und Gutschrift.</li>
<li><b>Mahnungen:</b> überfällige Rechnungen mit der nächsten Stufe.</li></ul>
<p>Vor der ersten Rechnung trägst du deine Angaben unter <b>Einstellungen › Rechnungen &amp; Angebote</b> ein.</p>` },
    { id: 'settings', icon: 'gear', title: 'Einstellungen', go: '#settings',
      kw: 'einstellungen drucker hinzufügen lagerorte darstellung hell dunkel glas funktionen druckkosten strompreis leerspule profile sicherung',
      html: `<p>Die Einstellungen sind in aufklappbare Gruppen sortiert; Admins sehen alle.</p>
<ul><li><b>Darstellung:</b> Hell/Dunkel/Automatisch, Stil, Druck-Symbol (gilt je Gerät). <b>Leiste unten anpassen</b> gilt je Konto auf allen Geräten, das
  <b>Hintergrundbild</b> für alle (je Gerät abschaltbar).</li>
<li><b>Funktionen:</b> Bereiche ein- und ausschalten, in aufklappbaren Gruppen mit Suchfeld oben. Kleinere Schalter stehen unter ihrem Hauptschalter in der
  Zeile <b>Unterpunkte</b>.</li>
<li><b>Konto:</b> „Meine Startseite“: welche Seite beim Öffnen kommt (je Benutzer).</li>
<li><b>Drucker:</b> + Weiteren Drucker hinzufügen: Name, Modell, IP, Seriennummer, LAN-Zugangscode.</li>
<li><b>Lager:</b> Lagerorte, QR-Codes und NFC, Mehrfarb-Einheiten, Leerspulen je Hersteller, Strichcodes, Filamentprofile aus dem Slicer, eigene Felder.</li>
<li><b>Preise für die Berechnung</b> (früher Druckkosten): Strompreis, Verbrauchsmaterial, Fehldruck-Aufschlag, Marge, Trocknen.</li>
<li><b>Rechnungen &amp; Angebote:</b> Absender, Steuer, Bank,
  E-Rechnung, Textbausteine.</li>
<li><b>Strom &amp; Steckdosen:</b> Schalter für „Drucker aus- und einschalten“ und den Notfall-Knopf, Strompreis, Steckdosen.</li>
<li>Außerdem: PV-Anlage, Waage, Benachrichtigungen, Home Assistant, Spoolman-Schnittstelle, KI, Speicherplatz, Modell-Bibliothek,
  Datensicherung &amp; Export.</li></ul>` },
    { id: 'library', icon: 'library', title: 'Modell-Bibliothek', go: '#library',
      kw: 'bibliothek stl 3mf obj step modell datei sammlung vorschau 3d ansicht makerworld printables schlagwort ordner neu sortieren netzlaufwerk eingangsordner lizenz',
      html: `<p>Eigene STL-, 3MF- und OBJ-Dateien mit Vorschaubild und drehbarer 3D-Ansicht, dazu STEP/SCAD/F3D zum Aufbewahren. Erst unter
        <b>Einstellungen › Funktionen</b> einschalten.</p>
<ul><li>Unten auf <b>Modelle</b> tippen und Dateien hineinziehen oder im Druckordner in den Ordner <b>Bibliothek</b> legen (Unterordner = Ordner in der
  Bibliothek). Schlagworte, Ordner, Quelle und Notiz je Modell.</li>
<li><b>Ordner</b>: oben „＋ Ordner“, im Modell-Dialog einen Ordner wählen. Neu hinzugekommene Modelle tragen <b>NEU</b>; der Filter „Neu“ zeigt sie zum Einsortieren;
  nach dem Speichern sind sie nicht mehr neu.</li>
<li><b>MakerWorld</b>: Titel, Ersteller, Lizenz und Profil kommen aus der heruntergeladenen 3MF; „Auf MakerWorld suchen“ findet die Seite wieder.</li>
<li>Zeigt Maße in mm sowie aus dem Druckarchiv, wie oft du es gedruckt hast und was es gekostet hat.</li>
<li><b>In den Druckordner</b> legt die Datei zum Slicen in den Ordner „Drucke“, geslicte Dateien gehen <b>in die Warteschlange</b>.</li>
<li><b>Herunterladen</b> speichert die archivierte Datei direkt auf deinem Gerät. Bei „nur Vorschau-Kopie, nicht druckbar“ lädt auch diese Kopie, drucken lässt sie sich nicht.</li>
<li>Braucht Speicherplatz: für eine größere Sammlung mehr Platz einplanen. Wie das auf deinem System geht, steht unter
  <i>Einstellungen › Speicherplatz</i> („Dauerhaft mehr Platz“).</li>
<li><b>Mehr › Selten gebraucht › Maßstab:</b> rechnet aus Ist- und Soll-Maß oder einem Maßstab 1:x die Prozentzahl für den Slicer aus.</li></ul>` },
    { id: 'empty-spools', icon: 'empty-spool', title: 'Leerspulen, Trocknen, Jahresrückblick, Import', go: '#empty-spools',
      kw: 'leerspulen mehrweg refill spule zählen trocknen protokoll getrocknet monatsrückblick abzeichen meilenstein karte bild ' +
        'jahresrückblick statistik jahr import excel csv spoolman übernehmen',
      html: `<ul><li><b>Leerspulen</b> (Lager › Leerspulen): Mehrweg-Spulen je Sorte zählen. Rolle aufgebraucht = automatisch +1; Hinweis, wenn mehr Refills da sind
        als Spulen.</li>
<li><b>Trocknungsprotokoll</b> (Rollenkarte › Trocknen): wann, wie lange, wie heiß, womit. Trocknen in der Mehrfarb-Einheit trägt die App selbst ein.</li>
<li><b>Kleine Bilder beim Wiegen und Trocknen</b> schmücken die beiden Fenster. Unter diesem Namen schaltest du sie in Einstellungen › Funktionen ab.</li>
<li><b>Jahresrückblick</b> (Mehr › Auswertung › Jahresrückblick): dein Druckjahr in Zahlen.</li>
<li><b>Import</b> (Einstellungen › Datensicherung &amp; Export): Rollen, Ausgaben, Drucker oder Druck-Historie aus Excel oder CSV übernehmen.
  Rollen auch aus dem Export von Spoolman (CSV, JSON) und Bambuddy (CSV) oder direkt von deinem Spoolman im Heimnetz,
  mit Vorschau, Dublettenprüfung und zurücknehmbar. Übersprungene Zeilen nennt die App mit Grund.</li>
<li><b>Monatsrückblick</b> (Mehr › Auswertung): dein Druckmonat als Karten. Jede Karte speicherst du als Bild. Es entsteht auf deinem Gerät.</li>
<li><b>Abzeichen</b> (Mehr › Auswertung): Meilensteine wie dein 100. Druck. Beim Erreichen kommt ein kurzer Hinweis.</li>
<li><b>HueForge</b> (Einstellungen › Datensicherung & Export): Filamente mit Farbcode und TD-Wert als HueForge-Bibliothek ausgeben,
   gemessene TD-Werte einlesen. Der TD-Wert steht im Steckbrief.</li>
<li>Alles einzeln abschaltbar unter Einstellungen › Funktionen.</li></ul>` },
    { id: 'homeassistant', icon: 'home', title: 'Home Assistant und Spoolman-Schnittstelle', go: '#settings?g=homeassistant',
      kw: 'home assistant mqtt mosquitto sensor dashboard automation spoolman klipper moonraker octoprint orcaslicer schnittstelle api verbrauch',
      html: `<p><b>Home Assistant</b> (<i>Einstellungen › Home Assistant</i>): Layerholm meldet Rollen und kg im Lager, jedes Fach (Rest in g, Farbe, Material),
        Status, Fortschritt und Restzeit je Drucker, fällige Wartung, freien Speicher und Fehler der NAS-Kopie als Sensoren.</p>
<ul><li><b>Über MQTT</b> (empfohlen; ein Meldeprotokoll für Geräte): Mosquitto-Add-on in Home Assistant,
   Broker-Adresse, Benutzer und Passwort eintragen. Die Sensoren erscheinen als Gerät
  „Layerholm“.</li>
<li><b>Direkt</b>: nutzt Adresse und Token aus <i>Einstellungen › Strom &amp; Steckdosen</i>; ohne Broker, aber ohne Gerät. Läuft Layerholm als Home-Assistant-Add-on, ist kein
  Token nötig: Adresse und Token leer lassen.</li>
<li>Die Adresse darf nicht weiterleiten und keinen Benutzer mit Passwort enthalten.</li>
<li><i>Sensoren ansehen</i> zeigt, was gesendet wird.</li>
<li><i>Statuskarte für HA</i> erzeugt den Text für eine fertige Dashboard-Karte.</li></ul>
<p><b>Spoolman-Schnittstelle</b> (<i>Einstellungen › Spoolman-Schnittstelle</i>): Klipper/Moonraker, OctoPrint (Plugin „Spoolman“), OrcaSlicer und die
  Home-Assistant-Integration „Spoolman“ können Layerholm wie einen Spoolman-Server nutzen: Rollen lesen und Verbrauch melden. Layerholm bucht ihn einmal pro
  Minute ab. Läuft gerade ein Druck, den Layerholm selbst gebucht hat, wird nicht doppelt abgezogen.</p>` },
    { id: 'qr', icon: 'qr', title: 'QR-Deckel, Fach-Etiketten, NFC, Inventur', go: '#stock',
      kw: 'qr code deckel etikett fach clip regal panda station kallax nfc rfid aufkleber chip scannen inventur zählen 3mf drucken makerworld',
      html: `<ul><li>Unter <b>Lager › QR-Codes</b> entstehen Rollen-Deckel und Fach-Etiketten als 3MF für Bambu Studio (Weiß + Schwarz).</li>
<li><b>Papier-Etiketten:</b> Auf der Etikettenseite wählst du Format und Aufbau (Standard, QR-Code groß, nur Text).
  „Als Bild speichern“ legt jedes gewählte Etikett als PNG mit 300 dpi auf deinem Gerät ab.</li>
<li><b>Nabenloch wählbar:</b> Ø 55 (1 kg, Polymaker 3 kg), Ø 63 (Sunlu 3 kg), Ø 52, Ø 32 (5-kg-Spulen) oder eigenes Maß. Unter 45 mm nur der Code ohne Nummer, damit
  er lesbar bleibt.</li>
<li>Fach-Arten: Regal-Klemme (1-01), Panda Station (P-1), Clip für runde Stangen mit einstellbarem Durchmesser (S-1), Klemm-Clip für jede Kante mit
  einstellbarer Dicke (C-1), flaches Schild zum Kleben, Schrauben oder mit Magneten (K-1), eigenes Clip-Modell hochladen (E-1).</li>
<li><b>Testdruck ohne QR-Code</b> (Regal-Klemme und Stangen-Clip): drei Größen A eng, B mittel, C locker, nur zum Anpassen. Er spart Material und
  Farbwechsel; erkennbar an 1, 2 oder 3 Punkten. Beim Stangen-Clip wählst du danach die passende Größe für die echten Schilder.</li>
<li><b>Regal-Klemme</b> für das Regal <a href="https://makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841"
        target="_blank" rel="noopener noreferrer">„Filament Rack System – Spool &amp; Filament Holder“ (MakerWorld ↗)</a>: Schild und Klemme sind ein Teil.
  Von vorne über die Strebe schieben, bis die Rastnasen auf beiden Seiten in den Löchern der Strebe einrasten; sie liegen am Lochrand an und ziehen die Klemme fest.
  Stehen zwei Regale nebeneinander, gibt es die Klemme auch über beide Streben. Sie sitzt eng (0,1 mm Spiel je Seite); zum Ausprobieren
  liefert das Häkchen <i>Testdruck ohne QR-Code</i> drei Größen (A eng, B mittel, C locker).</li>
<li>„Mit Aussparung für NFC-Aufkleber“ lässt auf der Rückseite Platz für einen NFC/RFID-Aufkleber.</li>
<li>Fächer ordnest du unter <b>Einstellungen › Lager › Lagerorte › ✎</b> den Lagerorten zu.</li>
<li><b>Inventur:</b> erst das Fach scannen, dann die Rollen (Karton-Strichcode, Deckel oder Nummer); Fehlendes umbuchen. Mit <b>Mehrere Fotos auf einmal
  auswerten</b> fotografierst du erst alle Rollen und wertest die Fotos in einem Zug aus. Deckel und Rollen-Etikett haken die Rolle ab,
  bei anderen Etiketten sagt dir die App, was du scannst.</li></ul>` },
    { id: 'ki', icon: 'robot', title: 'KI (optional)', go: '#settings?g=ki',
      kw: 'ki künstliche intelligenz ollama claude anthropic openai chatgpt mistral groq openrouter lm studio api schlüssel kosten datenschutz',
      html: `<p>Die App kommt ohne KI aus. Eine KI hilft beim Lesen von Bestellmails unbekannter Shops, bei freien Fragen an den Telegram-Bot und bei der Preissuche
        auf manchen Shopseiten. Mit den passenden Funktionen liest sie auch Kaufbelege und Fotos von Spulen-Etiketten.</p>
<ul><li><b>Eigener Server (Ollama, ein KI-Programm):</b> kostenlos, Daten bleiben zu Hause, braucht Rechenleistung.</li>
<li><b>Claude</b> oder <b>OpenAI-kompatibel:</b> API-Schlüssel nötig, Abrechnung nach Nutzung (Cent-Beträge). Aus Bestellmails und Kaufbelegen entfernt die App vorher
  Name, Anschrift, E-Mail, Telefon und IBAN, soweit sie diese erkennt. Ein Etikett-Foto geht unverändert hinaus.</li></ul>
<p>Einstellen unter <b>Einstellungen › KI</b>; „Verbindung testen“ kostet nichts.</p>` },
    { id: 'notifications', icon: 'bell', title: 'Benachrichtigungen und Telegram', go: '#settings?g=notify',
      kw: 'benachrichtigung meldung push ntfy telegram bot botfather token chat ruhezeit befehle druck fertig pause',
      html: `<p>Meldungen kommen über <b>ntfy</b> (ohne Konto), einen eigenen <b>Telegram-Bot</b> oder per E-Mail: Druck fertig (in Telegram mit Knöpfen zum Bewerten), Pause mit
        Grund, Teil kann runter, Mehrfarb-Einheit fast leer, Mindestbestand, Wunschpreis, Wartung.</p>
<ul><li>Telegram: @BotFather › /newbot, Token eintragen, dem Bot „Hallo“ schreiben, <i>Chat finden</i>, Testnachricht senden.</li>
<li>Befehle: /drucker, /ams, /bild, /bestand petg, /rolle grün, /knapp, /warenkorb, /wunsch, /angebote, /kosten, /warteschlange, /wuensche. Alle zeigt /hilfe.</li>
<li>Der Bot sucht in Material, Farbe und Hersteller. Nennst du nur einen Lagerort („wo ist Regal“), zeigt er, was dort liegt.
  /hilfe nennt nur Befehle eingeschalteter Funktionen.</li>
<li>Die ntfy-Adresse darf nicht weiterleiten und keinen Benutzer mit Passwort enthalten.</li>
<li>Eine Ruhezeit (z. B. 22–7 Uhr) hält nachts alles Normale zurück. Dringendes wie Fehler oder Pausen kommt sofort.</li>
<li><b>Sicherheitsmeldungen</b> (Rauchmelder, Notfall-Knopf, Trockner geht nicht aus) sind immer an. Sie kommen sofort über jeden eingerichteten Weg.</li>
<li><b>Druckdatei per Telegram:</b> geslicte Datei (bis 20 MB) an den Bot schicken. Sie liegt dann in der Warteschlange.</li>
<li><b>Telegram-Gruppe</b> (Standard aus): Bot zusätzlich in einer Gruppe, dort gehen Befehle; ausgewählte Meldungen kommen auch dorthin.</li>
<li><b>Monatsbericht:</b> am 1. des Monats eine Zusammenfassung des Vormonats.</li>
<li><b>Meldung kommt nicht an:</b> Die App versucht es erneut. Eine normale Meldung verwirft sie nach 3 Tagen, eine dringende nach 14 Tagen. Das steht dann im
  Protokoll (<b>Mehr › Status &amp; Updates › Protokoll</b>).</li></ul>` },
    { id: 'power', icon: 'bolt', title: 'Strom und Steckdosen', go: '#power',
      kw: 'strom steckdose shelly tasmota fritz dect home assistant kwh watt leerlauf ausschalten pv mac ip strompreis messen',
      html: `<p>Mit Steckdosen, die Strom messen, rechnet die App mit echten Werten je Druck, Trocknen und Drucker. Steckdosen ohne Messung schaltet sie nur.</p>
<ul><li><b>Einstellungen › Strom &amp; Steckdosen:</b> eine Steckdose pro Zeile: Shelly: <code>192.168.1.50</code>, Tasmota: <code>tasmota:192.168.1.51</code>, FRITZ!DECT: ` +
  `<code>fritz</code>, Home Assistant: <code>ha:sensor.drucker_leistung</code> (ohne Messung <code>ha:switch.drucker</code>),
  oder bequemer mit <b>Aus Home Assistant wählen</b>.</li>
<li><b>Aus Home Assistant statt IP-Adresse</b> (jeder Hersteller, den Home Assistant kennt): <i>Zugänge</i> ausfüllen,
  <b>Aus Home Assistant wählen</b>, ohne Messung unter <i>Nur schalten, ohne Messung</i> suchen, anhaken, <i>Übernehmen</i>, <i>Speichern</i>,
  dann <i>Drucker</i> zuordnen.</li>
<li>Home Assistant braucht unter <i>Zugänge</i> Adresse und Token (als Home-Assistant-Add-on nicht: dort leer lassen).</li>
<li>Die Adressen von Steckdosen und Home Assistant dürfen nicht weiterleiten und keinen Benutzer mit Passwort enthalten. Trag immer die Zieladresse ein.</li>
<li>Dosen abfragen, je Dose wählen, was dranhängt, speichern.</li>
<li>Ändert sich die IP einer Shelly-Leiste, findet die App sie an der MAC-Adresse wieder.</li>
<li>Optional: Hinweis oder automatisch ausschalten nach Leerlauf. Nie während eines Drucks oder beim Trocknen, und nicht, solange Düse, Bett oder ein
  anderer Heizer über 50 °C liegt. PrusaLink-Drucker und Drucker ohne Druckbett schaltet die App nie von selbst aus.</li></ul>
<p>Ohne Messung steht „misst nicht“ statt Watt. Die App schaltet dann nur, ohne Verlauf und ohne Strom je Druck oder beim
  Trocknen. Beim Leerlauf schaltet sie nur aus, wenn der Drucker seinen Zustand und alle Temperaturen meldet. Schalten ohne Messung lief bisher nur mit
  nachgebauten Steckdosen.</p>
<p>⚠ ${TERMS_UNCHECKED_OUTLETS}<br>⚠ ${TERMS_UNCHECKED_IDLE_OFF}</p>
<p>Ohne Steckdosen oder ohne Messung: Druckzeit × Watt des Druckers × Strompreis.</p>
<p>Kostet dein Strom je nach Uhrzeit verschieden viel, wähle unter <a href="#settings?g=costs&f=tariff-form">Einstellungen › Preise für die Berechnung</a> „Nach Uhrzeit“
  oder „Aus Home Assistant“. Schon gebuchte Drucke bleiben, wie sie sind.</p>` },
    { id: 'backup', icon: 'disk', title: 'Installation, Update, Sicherung', go: '#settings?g=backup',
      kw: 'installation update sicherung backup zurückspielen papierkorb gelöscht wiederherstellen passwort vergessen proxmox container vpn https',
      html: `<ul><li><b>Update:</b> Daten bleiben immer erhalten. <i>Proxmox/Raspberry Pi/Debian:</i> vorher Backup, Paket kopieren, entpacken,
        <code>bash layerholm/install.sh</code>. <i>Docker:</i> mit fertigem Abbild <code>docker compose pull && docker compose up -d</code>
        (meldet Docker, dass du keinen Zugriff hast,
        melde dich vorher bei ghcr.io an), selbst gebaut entpacken, <code>cd layerholm && docker compose up -d
        --build</code>. <i>Home Assistant:</i> Ordner <code>layerholm</code> nach <code>addons</code> kopieren, unter Apps (früher Add-ons)
        den Store öffnen, ⋮ › Nach Updates suchen › Aktualisieren.
        <i>Windows:</i> neues <code>Layerholm-Setup.exe</code> ausführen (Daten unter <code>C:\\ProgramData\\Layerholm</code>; bei der älteren Variante:
        Fenster schließen, Ordner ersetzen, <code>start-windows.cmd</code>). Danach die App am Handy einmal ganz schließen. Ausführlich: Heft „Installation und Einrichtung“
        Kapitel 19.</li>
<li><b>Sicherung:</b> jede Nacht ein Paket mit Datenbank, Kaufbelegen und eigenen Grafiken, gestaffelt aufbewahrt (Vorgabe: 7 Tage, 4 Wochen, 12 Monate)
        (<b>Einstellungen › Datensicherung &amp; Export</b>).</li>
<li><b>Zeitzone:</b> Unter <b>Einstellungen › Zeitzone</b> wählst du die Zone, in der die App Tage und Uhrzeiten rechnet.
  Sie gilt sofort und bleibt bei Updates erhalten. Davon hängen der Tag bei Buchungen und Dateinamen, die Nachtsicherung (ab 3 Uhr)
  und die Ruhezeit der Meldungen ab. Die Uhrzeiten in der Oberfläche zeigt dein Gerät in seiner eigenen Zeitzone.
  Ohne Wahl gilt <code>TZ_DISPLAY</code> aus der Umgebung, sonst Europe/Berlin.</li>
<li><b>Aufbewahrung:</b> Für Sicherung und ordnungsgemäße Aufbewahrung bist du selbst verantwortlich. Rechnungen und Buchungsbelege sind in Deutschland in der Regel
  8 Jahre, Bücher und Aufzeichnungen 10 Jahre unverändert und lesbar aufzubewahren. Frag im Zweifel deine Steuerberatung. Die App hilft, ersetzt das aber
  nicht.</li>
<li><b>Belegarchiv</b> (Funktion, Standard aus): legt jede Rechnung, Storno, Gutschrift und Mahnung als PDF (und XRechnung bzw. ZUGFeRD) in
  <code>Belege\\Jahr</code> auf dem NAS ab (nie überschrieben) und sichert Kunden, Projekte und Rechnungsbuch als CSV (nur die letzten Stände).
  <b>Einstellungen › Datensicherung &amp; Export › Aufbewahrung und Belegarchiv</b>.</li>
<li><b>Sicherung verschlüsseln:</b> Unter <b>Einstellungen › Datensicherung &amp; Export</b> legst du ein Passwort fest und bekommst einmal einen Wiederherstellungscode zum
Ausdrucken. Der Schritt im Assistenten
  lässt sich überspringen, dann liegen die Pakete im Klartext. <b>Passwort und Wiederherstellungscode weg = Sicherung weg.</b> Bewahre beides getrennt von Layerholm auf.
  Alte Klartext-Pakete entfernst du danach an derselben Stelle mit <b>Unverschlüsselte Pakete löschen</b>.</li>
<li><b>Sicherung prüfen:</b> einmal pro Woche spielt die App die neueste Sicherung in eine Kopie ein und prüft sie; ist sie kaputt, kommt eine Meldung und sofort
  eine neue Sicherung.</li>
<li><b>Alles als ZIP:</b> Excel-Mappe plus CSV je Tabelle zum Weiterverarbeiten (kein Ersatz für die Sicherung).</li>
<li><b>Papierkorb:</b> Gelöschtes bleibt 30 Tage und lässt sich zurückholen.</li>
<li><b>Beispieldaten & Zurücksetzen</b> (Einstellungen › Datensicherung &amp; Export): Beispieldaten zum Ausprobieren einspielen und später gezielt wieder entfernen, oder alle
  Daten löschen, auch API-Schlüssel, Webhooks und verbundene Assistenten (Konten, Drucker und Bibliothek bleiben, vorher automatische Sicherung).</li>
<li><b>Von unterwegs:</b> am einfachsten und sichersten per VPN (z. B. FRITZ!Box oder Tailscale), ohne Portfreigabe. Offen im Internet nur mit HTTPS,
  Zwei-Faktor-Anmeldung und <i>Einstellungen › Konto &amp; Benutzer › Zugriff von außen</i> (Heft „Installation und Einrichtung“, Kapitel 11). Unter Docker und im
  Home-Assistant-Add-on nur per VPN: Gib dort keinen Port ins Internet frei.</li>
<li><b>Nur dieser PC (Windows und Linux ohne Docker):</b> <i>Einstellungen › Konto &amp; Benutzer › Erreichbar</i> (nur Administratoren).
  „Nur dieser PC“ heißt: Nur der Browser auf diesem Rechner kommt an Layerholm heran. Handy und andere Geräte nicht.
  Nach dem Umstellen startest du den Dienst neu. Unter Windows legt nur das Setup die Firewall-Regel fürs Heimnetz an.
  Für den Weg zurück startest du das Setup noch einmal. Der Gast-Zugang (Port 3100) bleibt in beiden Fällen im Heimnetz erreichbar.
  In Docker und im Home-Assistant-Add-on lässt sich die Einstellung nicht ändern.</li>
<li><b>HTTPS unter Windows (ohne Docker):</b> <i>Einstellungen › Konto &amp; Benutzer › HTTPS</i> (nur Administratoren). Du brauchst ein eigenes Zertifikat,
  also zwei PEM-Dateien auf dem PC, auf dem Layerholm läuft, und trägst ihre Pfade ein. HTTPS gilt sofort, ohne Neustart; die Adresse mit http bleibt daneben erreichbar.
  Damit andere Geräte durchkommen, zeigt die Seite einen Befehl für die Windows-Firewall. Gib den Port nie im Router frei.</li>
<li><b>Mehr › Status &amp; Updates</b> zeigt Dienste, Speicher und Virenscanner, der Reiter <b>Protokoll</b> (nur Admins) die Ereignisse.</li></ul>` },
  ],
  // Frequent questions: help-faq-1.js and help-faq-2.js append them here
  faq: [],
};

/* Where the access code of a Bambu printer stands, per model (FAQ, printer card, setup wizard). Only menu paths that the maker states go into
   the list: both were read on 30.12.2026 in Bambu Studio (github.com/bambulab/BambuStudio, src/slic3r/GUI/ConnectPrinter.cpp).
   Every other model gets the general hint, nothing is guessed. */
/** Model names and the menu path on the printer's screen, as the printer writes it in English. */
var HELP_ACCESS_CODE_WAYS = [
  ['X1, X1 Carbon, X1E', 'Settings › Network › Access code'],
  ['H2D', 'Setting › Setting › LAN only › Access Code'],
  ['Alle anderen Bambu-Modelle', 'Einstellungen › Netzwerk (LAN-Zugangscode)'],
];

/** The list, one row per group of models. @returns {string} HTML */
var helpAccessCodeListHtml = () => `<ul>${HELP_ACCESS_CODE_WAYS.map(([models, way]) => `<li><b>${models}:</b> ${way}</li>`).join('')}</ul>
  <p>Die Wege für X1 und H2D stehen so in Bambu Studio, an echten Druckern sind sie ungeprüft. Nach einem Update des Druckers kann der Menüpunkt woanders liegen.</p>`;

/**
 * Folded help under the input fields.
 * @param {string} iface interface of the printer; only Bambu Lab has this code path, else the box stays hidden
 * @returns {string} HTML
 */
var helpAccessCodeHtml = (iface) => `<details class="small" data-accesscode${iface === 'bambu' ? '' : ' hidden'} data-css="margin:6px 2px 0">
  <summary>Wo finde ich den Zugangscode?</summary>${helpAccessCodeListHtml()}</details>`;
