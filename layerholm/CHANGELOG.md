# Was ist neu in Layerholm

Was hier steht: was sich in Layerholm geändert hat, neueste Änderungen oben. Was woanders steht: Einrichtung und Update in [INSTALLATION.md](https://github.com/layerholm/layerholm/blob/main/layerholm/INSTALLATION.md), Bedienung in der Hilfe der App.

Die laufende Version steht in der App unten in den Einstellungen und unter *Mehr › Status & Updates*.

## 01.01.2027: Passkeys, Rechte je Bereich, Angebot per Link und neue Lizenz

### Musst du etwas tun?
- **Lade offene Seiten nach dem Update neu.** Eine alte Seite kann keinen Druck mehr starten.
- **Läuft der Gast-Zugang auf einem eigenen Rechner:** Bring ihn auch auf diese Version.
- **Hast du noch Daten oder Sicherungen von vor dem 26.12.2026:** Diese Version nimmt sie nicht mehr an. Sie sagt es dir und ändert nichts daran. Das gilt jetzt auch für den Gast-Zugang. Bring die Daten zuerst in v2026.12.29 und aktualisiere dann. Läuft deine Anlage schon mit v2026.12.26 oder neuer, musst du nichts tun.
- **Startest du Layerholm mit eigenen Skripten:** Die deutschen Schalter `--passwort-zuruecksetzen` und `--2fa-zuruecksetzen` gibt es nicht mehr, nimm `--reset-password` und `--reset-2fa`.
- **Greifen eigene Skripte auf Layerholm zu:** Einige deutsche Pfade, Felder und Wörter gelten nicht mehr, stelle sie auf die englischen Namen um. Welche alten Namen bleiben, steht in [LEGACY-NAMES.md](https://github.com/layerholm/layerholm/blob/main/layerholm/LEGACY-NAMES.md). Ein unbekanntes Wort bei Druckergebnis, Zweck, Garantie, Kalibrierung, AMS-Fach oder Belegarchiv lehnt die App jetzt ab. Bisher nahm sie still die Vorgabe.
- **Nur mit Home Assistant:** Die alte Datenbank-Kopie `ha-sicherung.db` löscht die App bei der nächsten Sicherung, sobald die neue Kopie `ha-backup.db` fertig ist.
- **Nur bei der selbst gebauten Waage:** Nimm beim nächsten Flashen ESPHome 2026.11.3 oder neuer. Ältere Fassungen haben Sicherheitslücken in der Einrichtungsseite.

### Das ändert sich für dich

**Neue Lizenz:** Ab dieser Version steht Layerholm unter der AGPL-3.0 mit Zusatzbedingungen (Datei NOTICE). Versionen bis 29.12.2026 bleiben unter MIT. Einstellungen, Hilfe, Anmeldung, Kundenseite, Tablet, Wandanzeige und Gast-Zugang führen mit „Quellcode“ zu unserem GitHub.

Die großen Neuerungen. Was noch niemand an echten Geräten oder Diensten erprobt hat, ist gekennzeichnet.

- **Passkeys:** Du meldest dich mit Fingerabdruck, Gesicht oder PIN an, zusätzlich zum Passwort. Das geht nur über HTTPS oder localhost. Mit echten Geräten noch nicht erprobt.
- **Rechte je Bereich:** Der Admin erlaubt oder entzieht je Konto einzelne Bereiche. Ohne Einstellung bleiben die drei Rollen wie bisher.
- **Mehrere starten** (ab Werk aus): Du bestätigst je Drucker das freie Bett, die App startet nacheinander. Nicht an echten Druckern geprüft.
- **Bediener-Ansicht** (ab Werk aus): Eine große Seite für die Person am Drucker, mit Schritten zum Abhaken und Rollenprüfung per Scan. Der QR-Aufkleber eines Druckers führt dorthin. Nicht an echten Druckern geprüft.
- **Schichtvorschau:** „Schichten“ zeigt eine geslicte Datei Schicht für Schicht von oben. Mit echten Slicer-Dateien noch nicht erprobt.
- **Neue Rollenkarte:** oben Rest mit Restwert, bisheriger Verbrauch, Gramm je Woche und wann die Rolle leer ist, darunter die häufigsten Knöpfe und ein Diagramm mit Vorhersage.
- **Shop-Bestellungen einlesen** (Beta, ab Werk aus): Aus Etsy, Shopify, eBay oder einer eigenen CSV-Datei wird je Bestellung ein Projekt, erst nach deinem Klick. Nur mit nachgebauten Dateien geprüft, nicht mit einem echten Shop.
- **Verbrauch per Telegram buchen** (ab Werk aus): Schreib dem Bot „40 g vom schwarzen PLA“ und bestätige mit „Buchen“. Mit einem echten Telegram-Bot noch nicht erprobt.
- **KI-Assistent mit Anmeldung verbinden** (ab Werk aus): Du trägst im Assistenten die Adresse deiner App ein, klickst auf „Verbinden“ und erlaubst es als Admin, ohne API-Schlüssel. Verbundene Assistenten siehst und trennst du unter den API-Schlüsseln. Mit einem echten Assistenten noch nicht erprobt.

### Drucken und Drucker
- **Projekt wählen:** Jede Projektauswahl steht von A bis Z, ab zehn Projekten mit Suchfeld.
- **Jeder Start gilt nur für das Bett, das du bestätigt hast.** Lief inzwischen etwas auf dem Drucker oder war er nicht verbunden, startet die App nicht und du prüfst das Bett neu.
- **Drucker-Seite:** Die Restzeit steht groß über der Zeichnung. Seltene Aktionen findest du unter „Verwalten“ und „Düsen und Druckplatte“.
- **Druckdatei:** Kann die App sie während des Drucks nicht holen, versucht sie es nach dem Ende noch einmal.
- **Druckplatte wählen:** Die Auswahl beim Drucker nennt zu jeder Platte Typ und Größe.
- **Eine Druckplatte für mehrere Drucker:** Hak an der Platte unter „Passt auch in …“ die weiteren Drucker an. Wählst du sie an einem davon, wandert sie dorthin, und du kannst es rückgängig machen. Läuft am alten Drucker gerade ein Druck, fragt die App vorher. Den Preis teilt sie gleichmäßig auf diese Drucker. Nicht an echten Druckern geprüft.
- **Vorgewählte Platte:** Bei mehreren Druckern wählt die App keine Platte mehr vor, die in einem anderen Drucker liegt.
- **Warteschlange:** Hochladen steht oben. Jeder Eintrag zeigt zwei Knöpfe, der Rest liegt unter „Drucker, Reihenfolge und mehr“. Den Plan als Liste klappst du auf.
- **Fest einplanen:** Du bindest einen Eintrag an einen Drucker und löst ihn wieder. Die App sagt vorher, warum er nicht passt. Weicht nur die Düse ab, schlägt sie keinen Filamentwechsel mehr vor. Ein Doppeltipp auf den Pfeil verschiebt nur einmal.
- **Misslungenes Teil abwählen** (ab Werk aus): Löst sich ein Teil von der Platte, wählst du es ab und der Rest druckt weiter. Für Bambu Lab und Klipper, nicht an echten Druckern geprüft.
- **Nächster Druck:** Auf der Seite Warteschlange steht der Knopf „Warteschlange“ nicht mehr im Kasten.
- **Nächster Druck:** Ohne den Bereich Kundendaten nennt der Vorschlag den Wunschtermin eines Gasts nicht mehr. Die Reihenfolge bleibt gleich.
- **Konto löschen:** Der Name verschwindet jetzt auch bei den abgehakten Wunschtexten je Stück.
- **Wunschtexte und Nummern je Stück** (ab Werk aus): Trag je Stück einen Text oder eine laufende Nummer ein und hake sie ab. Texte aus einer eingelesenen Shop-Bestellung übernimmst du mit einem Klick.
- **Viele Drucker:** Ab sechs Druckern zeigt das Werkstatt-Tablet kurze Kacheln, Störungen zuerst; ein Tipp öffnet die volle Ansicht. In der Warteschlange stehen Datei, Schichten, Material und Hinweise dann vor den Druckern, weitere Drucker klappst du auf. „Mehrere starten“ sortiert die übrigen Drucker nach Grund.
- **An Bambu senden:** Liegt dieselbe Farbe zweimal im AMS, nimmt die App die Rolle, deren Rest reicht. Das Sende-Fenster nennt die Fächer und warnt, wenn eine Rolle knapp ist. Nicht an echten Druckern geprüft.
- **Wartung erledigt:** Ein Datum in der Zukunft nimmt die App nicht mehr an. Sonst bliebe die Erinnerung aus.
- **Für alles in der Warteschlange fehlt:** Die App zählt jetzt alle Rollen gleichen Materials und gleicher Farbe zusammen. „fehlt“ steht nur noch da, wenn sie zusammen nicht reichen.
- **Datei holen:** Den Knopf siehst du nur noch bei Druckern, die die Druckdatei herausgeben. PrusaLink gibt sie nur während des Drucks heraus.
- **Nicht eingerichtete Drucker** heißen jetzt überall „nicht eingerichtet“ und zählen am Werkstatt-Tablet nicht mehr als Störung.
- **Zeitleiste:** Datum und Uhrzeit liegen nicht mehr übereinander. Ein schmaler Balken zeigt seine ganze Nummer oder keine, den Namen siehst du beim Darüberfahren und in der Liste.
- **Bediener-Ansicht:** Hakst du „abnehmen“ ab, erledigt das auch den Punkt in „Wartet auf dich“. Nimmst du den Haken weg, kommt er zurück. Den nächsten Druck siehst du dort auch, wenn die App nicht an den Drucker senden kann oder darf, dann ohne „Starten …“.
- **Geldbeträge:** Wartungskosten, Versand und Mahngebühren speichert die App auf den Cent gerundet, auch beim Import von Ausgaben.
- **Lüften:** Bei ABS, ASA, HIPS, PC und PA erinnert dich die App vor dem Start daran. Abschalten kannst du das unter Funktionen.
- **Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X** (Beta, ab Werk aus, nur lesend): an keinem echten Gerät geprüft. „Filamentweiche“ steht nur noch bei Bambu.
- **Wartung:** Für Prusa-Drucker nutzt die App die Werte aus den Prusa-Anleitungen. Alte Aufgaben ändern sich erst mit „Übernehmen“. Jedes Intervall zeigt, ob es ein Richtwert ist oder von Prusa stammt.
- **Rollen mit Markennamen vor dem Material** („PolyTerra PLA“, „Hyper PLA“): Die App erkennt sie jetzt als PLA. Bisher schlug sie die Rolle nicht vor, warnte vor falschem Material oder fragte bei Creality nach, statt zu buchen.
- **Zugangscode finden:** Die App erklärt je Bambu-Modell, wo er steht. An echten Druckern ungeprüft.
- **Home Assistant:** Ein Link in den Anleitungen trägt die Repository-Adresse ein. Ungeprüft.
- **Ausgemusterte Druckplatte:** Sie liegt danach in keinem Drucker mehr. Mit „Rückgängig“ holst du sie zurück.

### Verlauf und Rückblicke
- **Gleicher Dateiname, falsche Datei:** Liegt auf einem Bambu-Drucker noch eine ältere Datei mit dem Namen deines Drucks, bucht die App sie nicht mehr. Sie vergleicht Restzeit und Schichtzahl mit dem laufenden Druck, nimmt die nächste passende Datei oder sagt dir, dass nur eine andere da ist. Nicht an echten Druckern geprüft.
- **Druck ohne Datei:** Beim Erfassen ist die Rolle vorgewählt, die du beim Senden gewählt hast oder die der Drucker gemeldet hat.
- **Externer Halter:** Meldet der Drucker ihn beim Start für einen Augenblick leer, zählt trotzdem das Fach, aus dem er druckt.
- **Drucke ohne Gramm:** Der Filter „Ohne Gramm“ zeigt sie, mit „Filament nachtragen“ und „Braucht keins“. Die Hilfe erklärt, warum Gramm fehlen.
- **Rolle aus einem Druck nehmen:** Öffne den Druck und tippe neben der Rolle auf „Entfernen“, oder trag 0 Gramm ein. Beim Speichern geht das Filament zurück auf die Rolle.
- **Richtige Rolle von Anfang an (Bambu):** Die App liest vom Drucker, welches Fach du beim Senden gewählt hast, und bucht diese Rolle. Bisher nahm sie manchmal die Rolle, die noch vom Druck davor geladen war. Ältere Drucker-Software meldet das Fach nicht. Nicht an echtem Gerät geprüft.
- **Anderes Fach beim Senden gewählt:** Kam der ganze Druck aus einer anderen Rolle als in der Datei, bucht die App ihn nach dem Ende auf diese Rolle um. Kleine Reste anderer Filamente aus der Datei zählt sie dazu. Nicht an echtem Gerät geprüft.
- **Testdruck und Abbruch:** Du markierst Drucke so, dann zählen sie in keiner Quote. Die Vorlage für den Import hat dafür die Spalte „Markierung“.
- **Druckdatei nachholen** (ab Werk aus): Die App holt die Datei noch einmal vom Drucker. Nicht an echtem Gerät geprüft.
- **Rückblicke:** Jahres- und Monatsrückblick beginnen mit einem Bild, das du speicherst. Die Strecke hat eine eigene Kachel. Im Monatsrückblick sind die Karten jetzt Kacheln.
- **„Ausgaben & Verbrauch“ und „Druckstatistik“:** Die wichtigsten Zahlen stehen groß oben, mit Vergleich zum Zeitraum davor. Die Einzelheiten klappst du nach Themen auf. Lange Druckzeiten passen in ihre Kachel, ab 100 Stunden ohne Minuten. Den Vergleich gibt es nur, wenn deine Daten den Zeitraum davor ganz abdecken, auch bei den Ausgaben.
- **Schneller mit vielen Drucken:** „Ausgaben & Verbrauch“ blockiert die App bei sehr großen Beständen nicht mehr.
- **Jahresrückblick mit „Nur ansehen“:** Auch diese Konten können jetzt zwischen den Jahren wechseln.
- **Jahresrückblick im Januar:** Er öffnet das letzte Jahr, in dem du gedruckt hast. Bisher reichte eine neu gekaufte Rolle, und die Seite war leer.

### Projekte und Tafel
- **Stand für Kunden:** Beim laufenden Schritt steht „(jetzt)“. Den Haken bekommen nur erledigte Schritte.
- **Tafel bei „Nur für mich“:** Die Spalten heißen „Idee“, „Geplant“, „In Druck“, „Fertig“ und „Erledigt“. Mit Verkauf bleibt alles wie vorher.
- **„+ Projekt“ auf der Tafel:** Der Haken „Auf der Tafel zeigen“ ist gesetzt, das Projekt steht danach auf der Tafel.

### Lager
- **Aufgebraucht und kein Mindestbestand:** Der Bestellvorschlag zeigt solche Sorten 90 Tage lang, mit „+ Einkaufszettel“ und „Nicht mehr bestellen“. Die Kachel „Nachbestellen“ nennt die Zahl. Im Steckbrief steht jetzt, dass die App ohne Mindestbestand nicht erinnert.
- **Anbrechen:** Eine neue Rolle behält ihr volles Gewicht als Rest. Bisher stand dort „Rest unbekannt“, und die Lagersumme sank.
- **Neue Rolle verbraucht:** Die Rollenkarte hat dafür unter „Weitere Aktionen“ den Knopf „Verbraucht“.
- **Ins AMS legen ohne AMS:** Die Meldung hat einen Knopf zum Anlegen. Danach wählst du gleich das Fach für die Rolle. „Kein AMS“ heißt es jetzt auch im Text.
- **AMS-Seite ohne Drucker:** Ist der Drucker nicht erreichbar, zeigt sie die Fächer aus der App, antippbar.
- **Zwei-Faktor am Handy:** „In der Code-App öffnen“ und „Schlüssel kopieren“, für Konten und im Gast-Zugang.
- **Sorten & Farben:** Die Seite heißt wie der Menüpunkt. Eine Farbe ohne Code, deren Name die App kennt, zeigt kein „?“ mehr.
- **Drucker einrichten:** Der Hinweis bei Bambu kommt ohne MQTT und FTPS aus, die Ports stehen in der Hilfe. „Filamentweiche“ erscheint nur noch bei Modellen mit zwei Düsen.
- **Meldungen unten:** Sie bleiben mindestens 6 Sekunden stehen, lange Texte und Fehler länger. Unter der Maus warten sie, ein Tipp schließt sie. Am Seitenende und in Fenstern scrollst du verdeckte Felder darunter hervor. Wechselst du die Seite, verschwindet die alte Meldung, „Rückgängig“ bleibt.
- **Kleinigkeiten:** Ein neues Projekt fragt nicht mehr „abgeschlossen“. Die mitgelieferte Druckplatte steht in der Auswahl mit ihrer Oberfläche.
- **Lager:** Unter der Liste steht, was die Zahl im Kreis und ihre Farbe bedeuten.
- **Einkauf:** Statt „Noch nie gekauft“ steht bei Sorten ohne Preis „Kein Preis gespeichert“.
- **Druck speichern und löschen:** Die Meldung sagt, ob Filament abgebucht, umgebucht oder zurückgebucht wurde.
- **Fenster schließen:** Eine verspätete Antwort führt nicht mehr zu einer Fehlermeldung.
- **Feste Fächer:** Ein Lagerort kann feste Fächer haben. Im Lager siehst du das Regal und ziehst Rollen an ihren Platz, mit Maus, Finger oder durch Antippen. Für jedes Fach druckst du auf Wunsch einen QR-Code. Der CSV-Export hat dafür die Spalte „Fach“.
- **Weg der Rolle:** Die Rollenkarte zeigt, wann die Rolle wohin kam. Er kommt auch mit, wenn du eine gelöschte Rolle aus dem Papierkorb holst.
- **Trockenmittel** (ab Werk aus): Die App erinnert dich, wenn du es in Trockenbox oder AMS wechseln solltest.
- **Abrasives Filament** (ab Werk aus): Carbon, Glasfaser und Ähnliches zählen bei Düsen-Wartung und Verschleiß stärker. Alte Drucke behalten ihre Kosten.
- **Lagerseite:** Oben stehen Rollen, Kilogramm, Restwert und „knapp oder leer“, ein Tipp filtert die Liste. Status, Material und Lagerort sind Knöpfe mit Anzahl, seltene Filter liegen unter „Mehr Filter“. Neu sortierst du nach wenig Rest, Alter, Preis je kg, letzter Benutzung oder Farbverlauf.
- **AMS mit Drucker:** Haben mehrere Drucker ein AMS, steht am Ort der Rolle immer der Drucker davor, zum Beispiel „P1S · AMS C · Fach 2“. Bisher stand er nur da, wenn zwei AMS gleich hießen.
- **Filament mit zwei oder drei Farben:** Mit „+ Weitere Farbe“ trägst du an der Rolle bis zu zwei zusätzliche Farbcodes ein. Lager, Rollenkarte, AMS-Ansicht und Etiketten zeigen die Rolle dann mehrfarbig. Für Suchen, Rechnen und Warnungen zählt weiter die erste Farbe. Mit einem echten AMS noch nicht erprobt.
- **Leerspulen mit eigenem Gewicht:** Trag bei jeder Sorte ein, was die leere Spule wiegt, zum Beispiel bei selbst gedruckten. Legst du einen Refill darauf, übernimmt die Rolle das Gewicht. Auf welcher Sorte er liegt, änderst du in der Rollenkarte.
- **Refill wiegen:** Öffnest du ein Refill, ordnet die App gleich die passende Mehrweg-Spule zu und zieht beim Wiegen deren Gewicht ab. Entfernst du den Haken „Refill“, gibt sie die Spule zurück.
- **Leergewicht je Hersteller:** „BambuLab“ und „Bambu Lab“ stehen jetzt in einer Zeile. Speicherst du dort ein Gewicht, gilt es für alle Schreibweisen. Marken ohne Rolle sind gekennzeichnet.
- **Lagerorte:** „Solo“, „SOLO“ und „solo“ zählen als derselbe Ort, auch beim Löschen.
- **Papierkorb:** Ist das Fach einer Rolle inzwischen belegt, kommt sie ohne Fach an ihren Lagerort zurück, und die App sagt es dir.
- **Export wieder einlesen:** Die Lager-Datei nimmt Fach und Refill mit. Rollen aus dem AMS kommen ohne Lagerort an. Ist ein Fach belegt oder zu hoch, nennt das die Vorschau.
- **Shop-Bestellungen:** Hast du alle Bestellungen einer Datei schon eingelesen, fragt die App nicht mehr nach der Währung.
- **Lagerort löschen:** Liegen dort noch Rollen, fragt die App, wo sie wirklich liegen. Du wählst einen anderen Ort oder ein freies Fach im Drucker. Sonst stehen die Rollen ohne Lagerort im Lager. Bisher behielten sie den Namen des gelöschten Orts.
- **Combo-Preis aufteilen:** Im Kaufbeleg trägst du ein, was Drucker und AMS einzeln kosten. Die App teilt den Preis der Combo im selben Verhältnis auf.
- **Etiketten:** Vor dem Drucken wählst du das Papier, die App merkt es sich je Gerät. Neu ist 54 × 17 mm für Brother QL. Nach dem letzten Etikett kommt kein leeres mehr. Die Knöpfe an Rolle und Druck drucken mit dem „Aufbau“, den du auf der Etikettenseite gewählt hast. Mit echten Etikettendruckern noch nicht erprobt.
- **Lager am Handy:** Die Liste beginnt weiter oben.
- **Farb-Alarm:** Die App warnt, wenn bei einem Material in einer Farbe zu wenig da ist, über alle Hersteller.
- **Farbe und eigene Art:** Die App sagt, wenn sie eine Farbe nur aus dem Namen schätzt. Eine eigene Art wählst du schon auf der Einkaufsliste.
- **Wiegen:** Ist die Rolle deutlich schwerer als vorher, fragt die App nach. Die Waage bucht und bietet „Rückgängig“.
- **Funktionsliste:** „Luftdicht verpackte Rollen“ ist ein Unterpunkt von „Eingeschweißte Rollen“.
- **Verliehene Rollen** erkennst du jetzt, wenn du eine Rolle wählst, etwa beim Erfassen eines Drucks. Die Rollenkarte zeigt oben „verliehen an …“. In der Trockenempfehlung und bei den Ladenhütern stehen sie nicht mehr, auch nicht in Meldungen und bei Telegram.
- **Import aus Spoolman:** Rollen mit 0 g Rest gelten als verbraucht und kommen nicht mit. Die Vorschau nennt sie und auch Zeilen mit mehr Rest als Rollengewicht. Das Kaufdatum ist der Tag nach deiner Uhr.
- **Unsinnige Zahlen und Daten** bei Lagerort, Rolle und Trockenmittel lehnt die App mit einem Satz ab, etwa minus 5 g oder „ausgepackt“ in der Zukunft. Alte Werte kannst du weiter speichern.
- **Inventur abbrechen:** Die Rückfrage nennt, was schon gespeichert ist: umgebuchte, gewogene und nachgebuchte Rollen. Bisher hieß es, nichts ändere sich.
- **Kleinteile löschen:** Ein gelöschtes Kleinteil liegt jetzt 30 Tage im Papierkorb. Du holst es mit Bestand und Stückliste zurück. Bisher war es endgültig weg.
- **Import:** Preise speichert die App auf den Cent und Gewichte in ganzen Gramm, wie beim Eintippen. Bisher blieben Excel-Zahlen wie 12,345 ungerundet.
- **Lager-Datei:** Am Ende stehen zwei neue Spalten, „Rollennummer“ und „Verliehen an“. Beim Einlesen lässt die App sie aus, die Rollen bekommen neue Nummern.
- **Etiketten:** Lange Namen laufen in weitere Zeilen, solange Platz ist. Bisher schnitt die App sie ab, obwohl unten Platz blieb.
- **Kleinteile ausbuchen:** Nimmst du mehr, als da ist, nennt die App den Bestand und bucht nichts, wie beim Zubehör. Bisher ging der Bestand still auf 0.
- **Inventur am PC:** Ein Haken in der Liste holt den Cursor nicht mehr ins Nummernfeld. Nach Tippen oder Scannen steht er weiter dort, und der USB-Scanner braucht wie bisher keinen Klick.
- **Inventur auf dem Handy:** Im Abgleich steht die Auswahl unter der Rolle, „Noch einmal suchen“ ist ganz zu lesen.
- **Rollenkarte:** Ein doppelter Tipp auf „Verbraucht“, „Anbrechen“ oder „Zurückholen“ bucht nur noch einmal.
- **Minus bei Bestand 0:** Der Knopf ist bei Kleinteilen und Leerspulen jetzt grau.

### Rechnungen, Projekte und Einkauf
- **Rechnung ohne Projekt:** Ein kurzes Fenster reicht. Die Grenze von 250 € nennt die App vor dem Ausfüllen.
- **Angebot per Link annehmen** (ab Werk aus): Dein Kunde nimmt ein freigegebenes Angebot über den Stand-Link an oder lehnt ab. Deine Notiz am Projekt sieht er dort nicht. Pflichtangaben und Widerrufsbelehrung für Privatleute liefert die App nicht.
- **Arbeitsschritte mit Zeit** (ab Werk aus): mehrere Schritte mit Minuten und Anzahl in der Kalkulation, auf Wunsch auch auf Angebot und Rechnung. Hat ein anderes Fenster die Schritte inzwischen geändert, fragt die App, bevor sie etwas überschreibt.
- **Auftragszettel:** Ergänzt du einen Schritt, schlägt die App übliche Nacharbeit vor. Arbeitsschritte aus der Kalkulation übernimmst du mit einem Knopf.
- **Gewinn je Drucker:** Die Druckstatistik vergleicht, was deine Drucker mit bezahlten Projekten einbringen. Kanalgebühr und Verpackung zieht die App vorher ab, Teile aus dem Bestand zählen bei keinem Drucker. Gebühr und Verpackung nimmt sie von der Rechnung. Ohne Rechnung gilt der Gebührensatz vom Tag, an dem du das Projekt als bezahlt markierst.
- **Vorschau** vor Rechnung, Gutschrift und Mahnung, ohne Nummer und ohne Speichern. Fehlende Angaben für die E-Rechnung stehen schon im Beleg.
- **Wareneingang:** Ein Teil aus einer Lieferung mit Versand im Preis bekommt keinen zweiten Versandanteil.
- **Einkaufspreise mit oder ohne MwSt.** (ab Werk aus): Du wählst beim Eintragen, was dein Preis ist, die App zeigt den anderen Betrag. In den Einstellungen legst du fest, womit sie rechnet. Alte Preise kennzeichnest du auf Wunsch gesammelt.
- **Druckwünsche mit mehreren Zeilen** zählen richtig.
- **Nicht mehr bestellen:** Willst du eine Sorte nicht mehr kaufen, tippst du im Bestellvorschlag oder unter „Wartet auf dich“ auf den Knopf. Die App schlägt sie dann nicht mehr vor. Mit „Wieder vorschlagen“ holst du sie zurück.
- **Einkaufszettel am Handy:** Ein Knopf öffnet die Wege auf den Zettel, die Preis-Ampel steht unter der Liste, die Knöpfe stehen in zwei gleichmäßigen Reihen.
- **Marktverkauf** (ab Werk aus, nur bei „Ich verkaufe“): Unter „Fertige Teile“ packst du eine Kiste, zählst nach dem Markt den Rest und buchst Bestand und Einnahme in einem Schritt. Trägst du Bargeld oder Kartenzahlungen ein, zählt dieser Betrag, sonst die Soll-Einnahme. Layerholm ist keine Kasse.
- **Monatsbericht:** „Sonstige Ausgaben“ nennt auch Hotends, Druckplatten, Wartung und nicht verteilten Versand.
- **Ausgaben in der Auswertung:** Kosten aus der Wartung zählen mit, wie auf der Ausgaben-Seite.
- **Jahresliste:** Die Fußnote sagt, dass gekaufte Drucker und AMS nicht darin stehen.
- **Cent bei der USt:** Deckt das gezahlte Geld nach einer Gutschrift genau den Rest, gleicht die Jahresliste ab 2027 einen Cent Rundung aus. Frühere Jahre bleiben, wie sie sind.
- **Fehlbestand und Materialwert:** Rechnest du mit Preisen ohne MwSt., gelten sie auch hier.
- **Fertige Teile:** Am Handy steht die freie Menge groß mit „Buchen“ daneben. Verkaufst du nicht, heißt die Spalte „Entnommen“. Der Hinweis „Nachdrucken“ nennt drei Teile, den Rest klappst du auf.
- **Ausgabenliste:** Beim Drucker steht wieder das Symbol, nicht mehr sein Programmtext.
- **Beträge mit Strich:** „7,-“, „7,– €“ und „€ 7,-“ gelten jetzt als 7 Euro, beim Tippen und beim Import. Bisher lehnte die App sie ab.

### Übersichtlicher im Alltag
- **Füllstand:** Eine neue Rolle zählt in der AMS-Ansicht als voll, wie im Fachdialog. Meldet das AMS etwas anderes, wählst du den Wert.
- **Gleiche Rollen:** Jede Liste zum Auswählen nennt die Rollennummer wie auf dem Etikett.
- **Zweiter Drucker:** Die mitgelieferte Druckplatte gehört dem ersten Drucker. Platten ohne Drucker stehen als „ohne Drucker“ in der Liste.
- **Combo:** Suche und leerer Einkaufszettel führen zum Kaufbeleg. Unter dem Drucker steht, was die anderen Geräte auf dem Beleg gekostet haben.
- **Druckerkarte:** Das AMS erscheint nach dem Speichern, „Es fehlen noch“ ändert sich beim Tippen und „Drucker gespeichert“ steht über den Knöpfen.
- **Kleinigkeiten:** klarere Wörter beim Einbuchen, bei „mitlesen“ und beim Wiederherstellungscode, ruhigere Ansicht am Handy.
- **Zahl und Einheit:** Dauer und Prozent brechen nicht mehr mittendrin um.
- **Warnungen:** „Alles zurücksetzen“ und die Fenster zu Konten nennen jetzt, was mit API-Schlüsseln, Webhooks, Passkeys und verbundenen Assistenten passiert.
- **Lesbarkeit:** Schwache Knöpfe, Schilder und Links haben in mehreren Stilen mehr Kontrast.
- **Fächer am Handy:** Die Kacheln zeigen den Namen der Rolle in höchstens zwei Zeilen.
- **Vorleser:** Er nennt dir jetzt die Namen der Eingabefelder.

### Bedienung
- **Schnellsuche:** Am PC steht „Suchen“ oben im Menü. Mit Strg+K (Mac: Cmd+K) oder „/“ suchst du von jeder Seite aus nach Seiten, Rollen, Projekten, Druckern und Einstellungen. „?“ zeigt alle Tastenkürzel. Abschalten kannst du das unter Funktionen.
- **Update-Hinweis:** Als Admin siehst du „Update da“ im Menü oder bei „Mehr“, bis du aktualisiert hast.
- **Leere Seiten:** Solange noch nichts da ist, zeigt die Seite eine Zeichnung und den ersten Schritt.
- **Kalender am Handy:** Ein leerer Tag ist nur eine Zeile, der heutige heißt „Heute“.
- **Gast-Zugang:** Deine Gäste wählen Farbe und Material in Kacheln.
- **Zwei-Faktor für Gäste:** Gäste richten die Zwei-Faktor-Anmeldung unter „Mein Konto“ selbst ein, wechseln das Gerät, schalten sie aus oder holen neue Ersatzcodes. Verlangt deine Werkstatt Zwei-Faktor, gibt es kein Ausschalten. Mit echten Handys noch nicht erprobt.
- **Ersatzcodes der Gäste:** Ein benutzter Code bleibt verbraucht, auch wenn du den Gast-Zugang neu aufbaust.
- **Mein Konto in der App:** Das neue Passwort gibst du zweimal ein. Zwei-Faktor und Passkeys stehen direkt darunter.
- **Druckarchiv und Düsen:** Hinweise und Angaben stehen nur noch einmal da.
- **Startübersicht:** Die Drucker stehen oben mit Balken und Restzeit. „Wartet auf dich“ zeigt drei Einträge, Kacheln ohne Meldung stehen in „Alles ruhig“. Deine Ordnung bleibt, „Standardordnung“ setzt sie zurück.
- **„Wartet auf dich“ nach einem Druck:** Die Liste sagt „Nimm das Teil von der Druckplatte“. Mit „Erledigt“ hakst du es für alle Konten ab.
- **Verbindung testen:** Das Ergebnis steht jetzt fest unter dem Knopf, mit Uhrzeit: bei der Kopie aufs NAS, beim Belegarchiv, bei Home Assistant, Benachrichtigungen, Statuslicht und Etikettendrucker.
- **Kopie aufs NAS:** Du findest sie jetzt weiter oben in *Datensicherung & Export*, direkt unter „Jetzt sichern“.
- **„Wartet auf dich“ am Handy:** „Später erinnern“ ist eine Uhr neben dem Satz.
- **„Mehr“:** eine Zeile je Ziel, am PC in Spalten.
- **Einstellungen:** am PC zwei Spalten mit kürzeren Erklärungen. Nur eine Gruppe ist offen, halb Getipptes bleibt stehen. Unlesbare gespeicherte Werte nennt die App.
- **Funktionsliste:** Kleinere Schalter liegen unter ihrem Hauptschalter in der Zeile „Unterpunkte“. „Termine am Druckwunsch“ und „Wunsch „In Bearbeitung““ stehen jetzt unter „Druckwünsche“ bei Komfort & Sicherheit. Deine Einstellungen bleiben.
- **Hell oder dunkel, Stil und Akzentfarbe** wählt jetzt jeder für sein Gerät, auch ohne Admin-Rechte.
- **Suche und Hilfe:** „Rolle“ zeigt zuerst das Lager. Bei „Darstellung“ öffnet sich der richtige Unterpunkt.
- **Kleinigkeiten:** Der Sicherungsschritt im Assistenten passt aufs Handy. Der Reiter „Fertige Teile“ steht vorn. Erklärungen stehen unter dem Feld. Die Tour endet, wo du sie gestartet hast. Technische Fehlermeldungen beginnen mit einem deutschen Satz. Nachtmodus Rot nennt den Farbnamen an der Spule.
- **Wunschseite:** Wer einladen darf, findet dort den Weg zur Seite „Gäste“.
- **Rollenkarte am Handy:** Die drei Knöpfe oben bleiben in jedem Stil im Fenster. Wird es eng, rutscht der dritte in die nächste Zeile.
- **Was ist neu:** Links sind jetzt anklickbar und öffnen ein neues Fenster. Sterne in Befehlen bleiben Sterne.
- **Drucker im Vergleich:** Am Handy steht jeder Drucker als Karte mit „Gewinn“ oben. Ab neun Druckern klappt die App den Rest ein.
- **Graue Schrift:** Kundenseite, Wandanzeige (nicht verbundene Drucker jetzt mit gestricheltem Rand), Einkaufsliste und Mail-Zertifikat sind besser lesbar.
- **IBAN auf Rechnung, Angebot, Gutschrift und Mahnung:** Die Vierergruppen bleiben in einer Zeile.
- **Werkstatt-Tablet:** „Zettel schreiben“ und „Bediener-Ansicht“ stehen in der Karte ihres Druckers.
- **Stil Kompakt am Touchscreen:** Knöpfe und Felder sind mindestens 40 Pixel hoch. Mit der Maus bleibt alles kompakt.
- **Jahres- und Monatsrückblick:** Das Bild zum Teilen zeigt dieselbe Druckzeit wie die Kachel, auch eine sehr lange passt ganz hinein.

### Einrichtung, Beispieldaten und Waage
- **Beispieldaten** passen zur Nutzungsart. Beispieldrucker starten nichts, zählen nicht für Abzeichen und verbrauchen keine Rechnungsnummer. Entfernst du sie, liegt eine eigene Rolle nicht mehr im AMS der Beispiele.
- **Beispielrollen:** Keine ist mehr vor ihrem Kauf angebrochen.
- **Einrichtungscode:** Du tippst ihn nicht mehr ab. Nach dem Windows-Setup und über den fertigen Link am Ende einer Linux- oder Proxmox-Installation trägt Layerholm ihn selbst ein. Unter Windows zeigt ihn der neue Startmenü-Eintrag **Layerholm Einrichtungscode** und kopiert ihn.
- **Waage:** Die Karte „WLAN der Waage einrichten“ zeigt die Schritte und einen QR-Code. An einer echten Waage ungeprüft.
- **Handbuch:** deutlich kürzer, Sonderfälle unter „Gut zu wissen“, Abläufe Schritt für Schritt mit Bildern.
- **Kopie aufs NAS:** Startest du zwei Kopien kurz hintereinander, laufen sie jetzt nacheinander und stören sich nicht mehr.
- **Verschlüsselte Sicherungen:** Fällt beim Zurückspielen der Strom aus, bleibt keine lesbare Kopie der Datenbank mehr liegen.
- **Linux mit eingehängtem Ordner `druckdateien`:** Die Warnung „liegen beide da“ bei jedem Update ist weg. Freigabe und Dateien bleiben, wo sie sind.

### Sicherung zurückspielen
- **Beschädigte Sicherung:** Layerholm prüft die Datenbank, bevor es etwas überschreibt. Ist sie kaputt, bekommst du eine klare Meldung und dein Stand bleibt.
- **Abgeschnittenes Paket:** Fehlt einer Sicherung das Ende, lehnt Layerholm sie ab. Bisher meldete es Erfolg, obwohl Fotos oder Belege fehlen konnten.
- **Abbruch mittendrin:** Scheitert das Zurückspielen, legt Layerholm die ersetzten Dateien wieder an ihren Platz. Geht dabei der Rechner aus, findest du die alten Dateien in `backups/replaced-files-…`, und das Protokoll nennt den Ordner.

### Zurück auf 29.12.2026
- Auf eine Version von vor dem 26.12.2026 kommst du nicht mehr zurück. Das Skript lehnt es ab und ändert nichts.
- Ein Konto mit entzogenem Bereich gilt dort als „Nur ansehen“ und sieht auch Material- und Druckkosten. Passkeys gibt es dort nicht. Setzt du dort die Zwei-Faktor-Anmeldung zurück, wiederhole das nach dem Update.
- Elegoo- und Flashforge-Drucker stehen dort als Bambu-Drucker ohne Verbindung in der Liste. Trag nichts ein und speichere die Karte nicht, dann sind sie nach dem nächsten Update wieder da.
- Testdrucke zählt die alte Version in ihren Quoten mit, die Markierung bleibt.
- Märkte gibt es dort nicht, eingepackte Stücke stehen als Reservierungen „Markt: …“ da. Übergibst, änderst oder löschst du dort eine, gilt das. Zurück in der neuen Version siehst du beim Abschluss eines Marktes, wie viel noch reserviert ist. Trag dann in die Kiste ein, was wirklich dabei ist.
- Die Einnahmen abgeschlossener Märkte fehlen dort in der Jahresliste. Lade die Liste fürs Finanzamt erst wieder in der neuen Version herunter.
- Sorten, die du auf „Nicht mehr bestellen“ gestellt hast, schlägt die alte Version wieder zum Nachkaufen vor.
- Löschst du dort ein Projekt und holst es aus dem Papierkorb zurück, fehlen seine freigegebenen Angebote und Arbeitsschritte. Bei einer Rolle fehlt dann ihr Weg. Lösch dort deshalb nichts, was du noch brauchst. Umsetzen kannst du Rollen dort, im Weg der Rolle steht das aber nicht.
- Hat ein Projekt Arbeitsschritte, rechnet die neue Version „Eigene Arbeit“ wieder aus den Schritten, auch wenn du dort eine andere Zahl eingetragen hast.

## 29.12.2026: Fertige Teile, Auftragszettel, neu sortiertes „Mehr“ und viele Korrekturen

### Musst du etwas tun?
- **Unter Windows einmal, wenn du Updates per Klick willst:** Spiele diese Version von Hand mit `Layerholm-Setup.exe` ein und setze im Setup bei „Update-Helfer einrichten“ den Haken. „Updates auf Klick einspielen“ ist in der App dann schon an. Ohne den Haken bleibt alles wie bisher.
- **Läuft der Gast-Zugang (bisher „Pforte“) auf einem eigenen Rechner:** Bring ihn auch auf diese Version.
- **Du öffnest Layerholm von unterwegs über einen Reverse-Proxy auf einem anderen Gerät** (NAS, Nginx Proxy Manager, Traefik): Trage seine Adresse unter *Einstellungen › Konto & Benutzer › Zugriff von außen* ein und schalte dort den Zugriff von außen ein. Ohne den Eintrag weist die App dich von unterwegs ab. Zu Hause ändert sich nichts.
- **Kosten an Wartungen** zählen jetzt auch bei den Ausgaben und in der Jahresliste. Hast du denselben Betrag zusätzlich als Ausgabe erfasst, lösche einen der beiden Einträge.

### Das ändert sich für dich

Die großen Neuerungen:
- **Fertige Teile:** Du druckst auf Vorrat? Layerholm führt den Bestand deiner Produkte mit Kosten je Stück.
- **Auftragszettel:** Je Projekt hakst du ab, was gedruckt, verpackt und übergeben ist.
- **„Wartet auf dich“:** Eine Liste zeigt, was gerade etwas von dir braucht.
- **„Mehr“ ist neu sortiert**, und die Suche führt dich direkt zum Knopf oder Schalter.
- **Kurze Tour:** Nach der Einrichtung zeigt dir die App auf Wunsch, wo alles ist.

Vieles davon ist ab Werk aus. Du schaltest es unter *Einstellungen › Funktionen* ein.

Neue Namen und Plätze. Die Suche in der App und in der Hilfe findet auch die früheren Namen.

- „Zulauf“ heißt „Unterwegs“
- „Wareneingang“ heißt „Ware einbuchen“
- „Gast-Pforte“ heißt „Gast-Zugang“
- „Gast-Pforte: Zugang zurücksetzen“ heißt „Gast-Zugang: Anmeldung zurücksetzen“
- „Auf einen Blick“ heißt „Startübersicht“
- „Übersicht (Auswertung)“ heißt „Ausgaben & Verbrauch“
- „Kosten (Seite)“ heißt „Ausgaben“
- „Druckkosten (Einstellungen)“ heißt „Preise für die Berechnung“
- „Kostenrechner (Reiter)“ heißt „Schnell rechnen“
- „Kalkulation (Reiter)“ heißt „Für ein Projekt (Angebot)“
- „Status“ heißt „Status & Updates“
- „Umsteigen“ heißt „Daten übernehmen“
- „Hotends & Düsen“ heißt „Düsen & Hotends“
- „Abschreibung“ heißt „Anteil Druckerpreis“
- „Abgegeben“ heißt „Weggegeben“
- „Auftrag“ heißt „Projekt“, beim Drucker „Druck“. Der Auftragszettel behält seinen Namen.

### Bedienung
- **Papierkorb:** Kunden und Unkostenbeiträge stehen dort jetzt mit deutschem Namen.
- **Oben auf „Mehr“** stehen vier Knöpfe: Einstellungen, Status & Updates, Hilfe und Problem melden. Am PC findest du sie unten in der Seitenleiste, Lager und Drucker stehen dort oben. Seltenes findest du unter „Selten gebraucht“.
- **Preis ausrechnen:** Rechner, Projekte und Angebote liegen hinter einer Kachel unter „Geld“.
- **Suche:** Sie findet jetzt Alltagswörter wie „Dunkelmodus“, „Sicherung“, „Passwort“ oder „Lagerort“ und springt zur passenden Stelle.
- **Eingaben gehen nicht mehr verloren:** Drückst du Esc oder gehst zurück, fragt die App nach, bevor sie ein ausgefülltes Fenster schließt.
- **Halb ausgefüllte Einstellungen:** Verlässt du die Seite, ohne zu speichern, fragt die App jetzt nach.
- **Stückzahl:** Beim ersten Antippen ist die vorausgefüllte Zahl markiert. Du tippst deine einfach darüber.
- **Startübersicht:** Sie nennt Rollen ohne eingetragenen Rest, damit du die Summe richtig liest.
- **Gast-Zugang:** Die Seite erklärt zuerst in einfachen Worten, was du brauchst. Die Befehle stehen eingeklappt darunter.
- **Kalender am Handy:** Im Monat siehst du je Tag einen Balken mit der Anzahl der Drucke. Tippst du darauf, öffnet sich der Tag.
- **Auswahllisten:** Die Menge steht jetzt vor dem Namen, damit ein langer Name sie nicht verdeckt.
- **Pfeil neben Texten:** Er zeigt dir, dass du auch auf den Text tippen kannst.
- **Bedienung mit der Tastatur:** Schließt du ein Fenster, stehst du wieder auf dem Knopf, der es geöffnet hat.
- **Über der Rollenliste** stehen zwei Knöpfe und „Werkzeuge ▾“. Dort findest du Inventur, Platz, QR-Codes, Farbmischer und Auswählen.
- **Neue Rolle:** Du siehst zuerst die wichtigen Felder. Alles Weitere steht unter „Mehr Angaben“.
- **Rolle am Handy:** „Wiegen“, „Lagerort“ und „Löschen“ stehen direkt auf der Karte. Das Restgewicht gibst du schon beim Anlegen ein.
- **Mehr Platz am Handy:** Die Reiter wischst du in einer Zeile. In Lager und Verlauf liegen die Filter hinter „Filter“, lange Hilfetexte hinter „So geht’s“.
- **Druckzeit ändern:** Du trägst sie jetzt in Stunden und Minuten ein.
- **Eigene Symbole:** Menüs, Überschriften, Reiter, Kacheln und Knöpfe zeigen gezeichnete Symbole statt bunter Emojis. Hilfe und Handbuch nennen die Knöpfe so, wie du sie jetzt siehst. Die Kopfleiste bleibt am PC und Tablet beim Scrollen stehen.
- **Suche in „Mehr“:** Treffer erscheinen schon beim Tippen.
- **Fachwörter** wie MQTT, Port oder Leitweg-ID haben eine kurze Erklärung.
- **Einkauf:** Die Erklärungen stehen unter den Feldern.
- **Einrichtung:** Der Schritt „Sicherung“ passt auf einen Handybildschirm. Die Tour endet im Lager.
- **Einladung für Gäste:** Die Seite zeigt die Passwortregel in einer Zeile. Alle Regeln klappst du auf.

### Fertige Teile und Projekte
- **Fertige Teile** (ab Werk aus): Lege Produkte an und ordne deine Drucke zu. Je Farbe siehst du, was gedruckt, lagernd, reserviert und frei ist. Ein Mindestbestand erinnert ans Nachdrucken.
- **Kosten und Lager der Teile:** Die App zeigt die Kosten je Stück und den Wert im Lager. Nimmst du Stücke für ein Projekt, stehen ihre Kosten dort unter „Aus dem Bestand“. Ein Projekt nimmt zuerst seine eigenen Stücke. Sie kosten nichts extra, weil ihre Kosten schon bei seinen Drucken stehen.
- **Rechnung und Bestand:** Nach „Rechnung stellen“ fragt die App, ob Stücke aus dem Bestand gehen. Nach einem Storno fragt sie, ob die Stücke zurück sollen. Die Frage gehört zu „Fertige Teile“, du kannst sie abschalten. Bei mehreren Teilen zählt sie ganze Produkte nach der Teileliste. Gibst du Stücke zurück, ist wieder reserviert, was vorher reserviert war. Löschst du ein Projekt, werden seine reservierten Stücke frei und kommen beim Wiederherstellen zurück.
- **Auftragszettel** (ab Werk aus): Teile, Schritte zum Abhaken, Versandangaben und ein Ausdruck auf A4 mit QR-Code.
- **Fehlende Teile nachdrucken** (ab Werk aus): Nach einem Fehldruck fragt die App, ob die Teile zurück in die Warteschlange sollen. Gehört der Druck zu einem Druckwunsch, zählen die fehlenden Teile wieder als offen. Dein Gast sieht dann zum Beispiel „7 von 10“, und der Wunsch gilt erst wieder als gedruckt, wenn der Nachdruck fertig ist.
- **Druck für einen Druckwunsch von Hand erfassen:** Bei Wünschen mit mehreren Teilen trägst du „Teile auf der Platte“ ein. Gelungene Teile zählen am Wunsch mit. Sind alle beisammen, steht er auf „Gedruckt“.
- **An Abholung erinnern** (ab Werk aus): Liegt Fertiges zu lange, sagt die App der Werkstatt Bescheid. Dem Gast schickt sie nichts.
- **Lizenz-Hinweis** (ab Werk aus): Schließt die Lizenz eines Modells den Verkauf aus oder schränkt ihn ein, steht das beim Kalkulieren und Verkaufen. Das ist keine Rechtsberatung.
- **Wartet auf dich** sammelt pausierte und fertige Drucke, Fächer, Wartung, Wünsche, Nachbestellungen, verliehene Rollen, feuchte Orte, Mahnungen, fehlgeschlagene Sicherungskopien, überschrittene Liefertermine und offene Defekte. Dringendes steht oben. Antippen führt zur Stelle. Die Startübersicht zeigt diese Punkte nicht mehr doppelt.
- **Projekte und Kunden:** Der Preis steht groß, die Kosten stehen klein darunter. Beim Kunden siehst du, was bezahlt ist.

### Drucken und Drucker
- **Nächsten Druck vorschlagen** (ab Werk aus): Ist ein Drucker fertig, zeigt die App den passenden Eintrag der Warteschlange. Starten musst du selbst.
- **Zeitleiste je Drucker** (ab Werk aus): Die Warteschlange zeigt, was läuft, was folgt und ab wann der Drucker frei ist. Der Zeitplan plant nicht mehr auf defekten oder stummen Druckern. Ungeprüft mit echten Druckern.
- **Leerer Drucker aus einer älteren Version:** Die App wählt ihn nicht mehr vor, solange es andere Drucker gibt.
- **Warteschlange:** Sie nennt Farben beim Namen und sagt dir vor dem Start, bei welchen Rollen der Rest unbekannt ist.
- **Vor dem Start** fragt die App nach der Druckplatte, wenn die Datei einen Plattentyp nennt. Fällige Wartung steht am Drucker und in diesem Fenster. Beides kannst du abschalten.
- **Notizzettel je Drucker** mit Datum und Name, zum Abhaken. Gäste sehen ihn nicht. Konten mit „Nur ansehen“ lesen den Text ohne den Namen.
- **Neue Installation:** Die App legt keinen Drucker mehr vorab an. Deinen ersten trägst du selbst ein oder übernimmst ihn aus der Suche. Vorhandene Drucker bleiben.
- **Aufkleber für den Drucker:** QR oder NFC, öffnet seine Seite. NFC ist dafür nicht an einem echten Gerät geprüft.
- **Bambu nach neuer IP wiederfinden** (ab Werk aus). An einem echten Gerät nicht geprüft.
- **Sensoren aus Home Assistant am Drucker** (ab Werk aus): bis zu vier Werte je Drucker, nur zum Lesen. Mit einem echten Home Assistant nicht geprüft.
- **Schmales Fenster neben dem Slicer** (ab Werk aus): Rollen mit Rest und Ort und Druckwerte zum Kopieren.
- **Düse wechseln:** Unter der Druckerkarte steht die eingelegte Düse mit dem Knopf „Wechseln“. Eine eingelagerte Düse behält ihren Drucker, und ab zwei Druckern sortierst du die Liste auch danach.
- **Rolle wählen mit Suche:** Beim Erfassen und Bearbeiten eines Drucks stehen die Rollen dieses Druckers oben. Alle anderen findest du über Marke, Material, Farbe, Ort, Deckel oder Nummer.
- **Düsen beim Druck:** Die Düsen dieses Druckers stehen oben, die der anderen hinter „Andere Drucker“. Fehlt bei zwei Düsen die Seite, sagt die App es dir.
- **Eingelegte Rollen im Kleinen:** Die Druckerseite zeigt alle AMS und die externe Spule. Tippe ein Fach an, um die Rolle zu öffnen. Ausschalten: *Funktionen › Eingelegte Rollen auf der Druckerseite*.
- **Verlauf eines Drucks:** Ein Alarm vom Rauchmelder und der Notaus stehen bei jedem Druck, der gerade läuft.

### Kosten und Strom
- **Druck-CSV:** Die Spalte „Abschreibung €“ heißt jetzt „Anteil Druckerpreis €“. Alte Dateien liest der Import weiter.
- **Kosten-CSV:** Sie nennt jetzt auch den Drucker.
- **Versand bei Teillieferungen:** Buchst du nur einen Teil einer Bestellung aus „Unterwegs“, bekommt er jetzt seinen Anteil am Versand. Bisher trug die erste Teillieferung den ganzen Versand. Der Rest kommt mit den späteren Lieferungen.
- **Extra Versand:** Verlangt der Händler für eine Lieferung extra Versand, trägst du ihn unter *Zusätzlicher Versand für diese Lieferung* ein.
- **Strompreis nach Uhrzeit oder aus Home Assistant:** unter *Einstellungen › Preise für die Berechnung*. Ab Werk bleibt es bei einem Preis, und gebuchte Drucke ändern sich nicht. Mit einem echten Preis-Sensor nicht geprüft.
- **Spülung und Wischturm** (ab Werk aus): Du siehst je Druck, wie viel Filament in den Abfall ging, und die Summen je Monat. Ungeprüft mit echten Druckern.
- **Schneller bei großen Beständen:** Startübersicht, „Wartet auf dich“, Status, Drucker, Auswertung und Mahnungen laden zügiger.
- **Unlesbarer Preis:** Steht ein beschädigter Preis oder Aufschlag in der Datenbank, buchst du Drucke trotzdem. Die App rechnet mit der Vorgabe und nennt dir den Wert.
- **Drucker aus- und einschalten:** Den Schalter und den Strompreis findest du jetzt auch unter *Einstellungen › Strom & Steckdosen*.

### Lager und Mehrfarb-Einheiten
- **Lagerorte:** Bei „Nur für“ hakst du mehreres an und legst eigene Arten an, auch für Rollen. Neue Orte legst du aus einer Vorlage an und bringst sie in deine Reihenfolge. Jeder Ort hat eine Art: Filament, Produktlager oder beides. Für AMS und CFS brauchst du keinen Lagerort.
- **Ware einbuchen:** Eine eigene Art wählst du je Rolle. Der Vorschlag für den Platz richtet sich danach.
- **Großes AMS:** Das AMS 3H gibt es nur am H3C, das AMS 3P nur am P3C. Eine unpassende Einheit ist markiert, andere Modelle zeigen keine. In der Zeichnung stehen ungerade Fächer vorn, gerade hinten.
- **Zwei externe Spulen** und zusätzliche Fächer legt die App an, wenn der Drucker sie meldet und „Mehrfarb-Einheit automatisch erkennen“ an ist.

### Hilfe und Bedienung
- **Seite für Gäste:** Oben steht jetzt das Zeichen von Layerholm. Der Datenschutztext beginnt mit Links zu seinen Abschnitten. Am Handy sind die wichtigen Knöpfe breiter.
- **Fehler melden von jeder Seite:** Oben sitzt ein Käfer. Die Seite steht schon im Text. Den Text sendest du über GitHub oder per E-Mail an layerholm@gmail.com. Bis zu fünf Bilder nimmst du dazu, speicherst oder teilst sie und hängst sie selbst an. Mit „Nur ansehen“ gibt es den Knopf nicht.
- **Links in Hilfe und Suche** führen genau an die Stelle und heben sie kurz hervor. Fehlt die Stelle bei dir, steht da, warum.
- **Tour:** Bei „Später“ fragt die App an einem anderen Tag noch einmal. Unter „Hilfe“ startest du sie jederzeit.
- **Werkstatt-Tablet:** „Zettel schreiben“ steht unter dem Drucker.
- Nach einem Sprung zieht die App die Seite nicht mehr zurück, wenn du weiterrollst.

### Windows, Einrichtung und Daten
- **Gast-Zugang:** Auch Setup, Skripte und Anleitungen nennen ihn jetzt so statt „Pforte“. Der Windows-Dienst und die Firewall-Regel behalten den Namen „Layerholm Gast-Pforte“.
- **„Jetzt installieren“ geht auch unter Windows:** Layerholm lädt die neue Version, prüft die Signatur und spielt sie ein. Startet sie nicht, läuft danach wieder die alte. Während eines Drucks startet kein Update, und ohne deinen Klick installiert die App nichts.
- **Windows kann das Setup sperren**, denn es hat kein gekauftes Zertifikat. Die App nennt dir dann diesen Grund. Wir haben das Update auf Klick in einer virtuellen Maschine mit Windows 11 geprüft, diese Sperre an einem echten Rechner noch nicht.
- **Status:** „Updates“ steht jetzt oben auf der Seite. Klickst du dort auf „Jetzt prüfen“ oder einen anderen Knopf, bleibst du an deiner Stelle und landest nicht mehr am Seitenanfang.
- **HTTPS im Windows-Setup und in der App** (ab Werk aus): Du trägst dein eigenes Zertifikat ein, im Setup auf der Seite „HTTPS“ oder später unter *Einstellungen › Konto & Benutzer › HTTPS*. Die Statusseite zeigt, bis wann es gilt und warum HTTPS nicht gestartet ist. Für andere Geräte braucht Windows eine Freigabe in der Firewall.
- **HTTPS startet nicht:** Hat der Schlüssel ein Passwort oder passt er nicht zum Zertifikat, sagt die App dir das und nennt den nächsten Schritt.
- **Windows, Update misslungen:** Startet die neue Version nicht, gelten wieder alle Einstellungen von vorher.
- **Installationsanleitung:** `INSTALLATION.md` ist nach Wegen sortiert. Du liest nur deinen Abschnitt.

### Fehlerbehebungen
- **Falsche Rolle abgebucht:** Die App bucht nicht mehr von selbst von einer Rolle in einer anderen Farbe als in der Druckdatei. Meldet der Drucker das Fach, gilt das Fach. Sonst fragt dich die App unter „Druck erfassen“.
- **Bedarf:** Fehlt eine Farbe, steht sie als eigene Zeile mit ihrem Namen da. Vorher rechnete die App eine Rolle in anderer Farbe mit.
- **Leerer Eintrag „Drucker“:** Ältere Installationen brachten ihn mit. Die App zeigt ihn nicht mehr in den Listen, solange du nichts bei ihm eingetragen hast.
- **Daten nicht geladen:** Kacheln, Listen und die Statusseite sagen das jetzt. Vorher stand dort zum Beispiel „Nichts fällig“ oder „alles im Lager“.
- **Auskunft für Kunden:** Sie nennt auch Kundenart und Steuersatz.
- **Farbfilter im Lager:** Ohne Auswahl zeigt das Feld einen Regenbogen. Vorher war es rot, als wäre ein Filter aktiv.
- **Nachtmodus Rot:** Auch Emojis und die Schilder der Tafel sind jetzt rot und gut lesbar.
- **Druckwünsche:** Die Erklärung zum Annehmen steht nur noch einmal über der Liste.
- **Seitenleiste am PC:** Sie zeigt, dass unten noch Einträge kommen.
- **Sonnenstunden:** Den Hinweis auf einen späteren Start siehst du nur noch, wenn er mehr Sonne bringt.
- **Home Assistant:** Ein leerer Wert zählt nicht mehr als 0. Erreicht Home Assistant den Schalter einer Steckdose nicht, schließt die App aus der gemessenen Leistung, ob sie an ist.
- **Projekt löschen:** Lehnt die App das Löschen ab, weil es eine Rechnung gibt, bleiben alle Drucke beim Projekt. Vorher waren sie danach ohne Projekt.
- **Projekt aus dem Papierkorb:** Es bekommt seine Drucke und Kosten zurück. Für Projekte, die du vor diesem Update gelöscht hast, gilt das nicht.
- **CSV-Import:** Zeichen wie - + = @ am Anfang eines Textes bleiben stehen. Aus „-20 °C lagern“ wurde vorher „20 °C lagern“.
- **QR-Etikett am Lagerort:** Ist die Nummer falsch getippt, speichert die App nichts. Vorher legte sie den Ort trotzdem an.
- **Wartungskosten** fehlten auf der Seite „Ausgaben“, in ihrer CSV-Datei und in der Jahresliste. Jetzt stehen sie dort.
- **Mahnung für eine Testrechnung:** Probierst du sie vor der Fälligkeit aus, sagt dir das Fenster das jetzt. Die neue Frist zählt ab der Fälligkeit.
- **Zugriff von außen:** Einen Proxy ohne Eintrag hielt die App für ein Gerät zu Hause und ließ Fremde bis zur Anmeldung durch. Jetzt weist sie solche Zugriffe ab und sagt, was fehlt.
- **Rechnung bis 250 €:** Die Hilfe erklärt, dass Kunde und Steuernummer auch bei Kleinunternehmern fehlen dürfen, und nennt die Ausnahmen.
- **„Was kostet das?“** unter *Schnell rechnen* rechnet jetzt mit der gewählten Rolle. Vorher kamen zwei verschiedene Beträge heraus.
- **Darstellung am Handy und PC:** Unsichtbare Pfeile, blasse Schrift, Knöpfe ohne Abstand und umbrechende Kopfzeilen sind behoben.
- **Status & Updates:** Oben steht jetzt zum Beispiel „6 zum Prüfen“, damit du die Zahl nicht mit den „Hinweisen aus dem Betrieb“ verwechselst.
- **Windows mit `start-windows`:** Ein Ordner, in dem nur Ordner mit Zahlen als Namen liegen, gilt nicht mehr als Modell-Bibliothek.
- **Zeichnung von H3C und P3C:** Drucker-Seite und Werkstatt-Tablet zeigen jetzt den Rest, den die App führt. Vorher stand dort der Schätzwert des AMS.
- **Rollen und Papierkorb:** Änderungen an alten Drucken landen auch bei einer Rolle im Papierkorb. Eine von Hand angebrochene Rolle bleibt angebrochen.
- **Restgewicht an zwei Geräten:** Die App fragt, bevor dein gewogener Wert einen neueren Rest überschreibt.
- **Spoolman:** Bei Verbrauch auf einer falschen Rolle fragt die App, ob die Gramm zurück sollen. „Druck fertig“ zieht gemeldete Gramm nicht zweimal ab.
- **Inventur:** Rollen aus einem gelöschten Lagerort stehen unter „Ohne Lagerort“.
- **Inventur, „Doch da“:** Die Rolle gilt wieder als luftdicht verpackt, wenn sie es vorher war.
- **Abholtermin beim Nachdruck:** Druckst du Teile für einen Gast nach, siehst du seinen Termin weiter am Wunsch und kannst ihn löschen.
- **Druckliste als CSV:** Sie nennt jetzt den Drucker. Liest du sie wieder ein, bleibt er am Druck. Kennt die App den Namen nicht, sagt dir das die Vorschau. Sie warnt auch beim Import von Kosten.
- **Fehlbestand:** Eine Rolle, die du bei der Inventur nicht findest, zählt nicht mehr als leer gedruckt und nicht als Verbrauch. Die Auswertung nennt sie mit Gewicht und Wert.
- **Gelöschte Rollen:** Rückblicke und Auswertungen kennen Hersteller, Material und Farbe weiterhin.
- **Proben** zählen nicht mehr beim Gewicht der gekauften Rollen. Die Lager-CSV hat dafür die Spalte „Probe“.
- **Einstellungen:** Klappst du einen Abschnitt zu, verschwinden auch seine Knöpfe. Vorher blieb zum Beispiel ein „Speichern“ ohne Zusammenhang stehen.
- **Tafel als Liste** passt aufs Handy: zwei Zeilen je Projekt, nichts ist mehr abgeschnitten.
- **Stile „Glas“ und „Mac“:** Die Hauptpunkte der Navigation sind im dunklen Modus gut lesbar.
- **Kaufbelege:** Bei kurzen Rechnungen steht der Händler als Verkäufer da, nicht mehr die Marke des gekauften Druckers.
- **Gleiche AMS-Namen:** Haben zwei Drucker ein „AMS A“, steht der Drucker jetzt überall davor, zum Beispiel „H2D · AMS A · Fach 3“.
- **Betttemperatur über 200 °C** aus einer eingelesenen Lagerliste zählt jetzt zur Düse. Vorhandene Profile berichtigt die App beim Start.
- **Belege auslesen:** Umbrochene Namen, mehrere Seiten und englische Rechnungen liest die App vollständiger. Fehlen Posten zum Gesamtbetrag, nennt sie die Summe.
- **Suche in langen Listen:** Etiketten, QR-Deckel, Verlauf und Inventur haben ab zehn Einträgen ein Suchfeld. Bei den Etiketten wählt „Alle“ nur, was du gerade siehst.
- **Rolle über die Nummer finden:** Tippe im Lager „255“ oder „Rolle 255“ ein, dann steht die Rolle ganz oben. Trifft die Suche nur einen Teil einer Sorte, steht dort „1 von 4“.
- **Ausgaben:** Die Seite zeigt zuerst 100 Posten, weitere lädst du per Knopf. Summen und Suche gelten für alle.
- **Viele Drucker:** Mit mehr als drei Druckern zeigt die Warteschlange je Eintrag den empfohlenen, die anderen klappst du auf. Lange Warteschlangen und die Liste unter der Zeitleiste sind eingeklappt.
- **Druckerknöpfe:** Abgebrochene Drucke und offene Meldungen siehst du jetzt am Knopf, farbig und als Text. Am Handy stehen viele Drucker in zwei Spalten.
- **Drucker nicht verbunden:** Die Startübersicht zeigt „Nicht verbunden“ statt des letzten Standes.
- **Düsenliste:** Bei Druckern mit zwei Düsen steht die Seite dabei, und die Zahl sagt „im Lager“.
- **Druckwunsch mit mehreren Teilen:** Am Wunsch steht jetzt „5 von 12 Teilen fertig“. Bisher zählte die App dort die Drucke, auch Fehldrucke.
- **Rechnung ohne eingestellten Steuersatz:** Das Fenster sagt Kleinunternehmern, wo sie den Haken setzen.
- **Rollen suchen:** „weiss“ findet auch „Weiß“, und umgekehrt.
- **Löschen:** Die Rückfrage nennt die Rolle, das Hotend oder die Ausgabe beim Namen.
- **Lagerort suchen:** „Regal 2“ findet nur Regal 2. Vorher zeigte die Liste auch Rollen, bei denen irgendwo eine 2 im Text stand.
- **Rolle verbraucht:** Nach einem eingetragenen Druck zählt die App die leere Rolle nicht mehr zu den übrigen im Lager.
- **Zu viel Gramm:** Trägst du einen Druck von Hand ein und auf der Rolle ist deutlich weniger drauf, fragt die App vor dem Speichern nach.
- **Inventur mit Rollennummer:** Tippe die Nummer der Rolle ein, zum Beispiel „105“, und die App hakt sie ab. Die Nummern stehen jetzt auch in der Liste.
- **Druck bearbeiten:** Wählst du einen anderen Drucker, zeigt die App gleich dessen Düsen.
- **Drucker bricht die Verbindung ab:** Die Meldung steht jetzt auf Deutsch da.
- **Reiter „Drucker“:** Die rote Zahl zählt nur noch, was du erfassen oder bewerten sollst. Laufende Drucke zählen nicht mehr mit.
- **Farbnamen:** Kennt dein Lager die Farbe einer Druckdatei, steht überall der Name deiner Rolle. Vorher hieß dieselbe Farbe einmal „Grau“ und einmal „Silber“.
- **Fenster schließen:** Das X oben rechts fragt nach, bevor deine Eingaben verloren gehen. „Abbrechen“ schließt weiter sofort.
- **Verlorene Rollen:** Eine Rolle, die du bei der Inventur nicht gefunden hast, heißt im Lager „Fehlbestand“ statt „Verbraucht“.
- **Lagerort suchen:** Ab zehn Lagerorten steht neben der Auswahl eine Lupe mit Suchfeld.
- **Wunsch mit mehreren Farben:** Geht ein Druck schief, zählt die App ihn bei der Farbe, die noch offen ist. Vorher nahm sie der fertigen Farbe ein Teil weg.
- **Beleg mit Rabatt:** Kostet ein Artikel mehr, als du nach dem Rabatt bezahlt hast, erkennt die App ihn trotzdem.
- **IBAN auf Belegen:** Die Nummer steht in der Fußzeile des PDFs immer in einer Zeile.
- **Kleinteile:** Die App nennt die fehlende Menge und fragt nach, wenn du verschiedene Einheiten zusammenführst.
- **Beträge** ab 1.000 € stehen mit Punkt. CSV und E-Rechnung bleiben unverändert.
- **Ausgaben:** Druckplatten mit Preis zählen jetzt auch auf der Seite „Ausgaben“, in der CSV-Datei und in der Auswertung. Gekaufte Proben stehen jetzt auch in der Jahresliste.
- **Auswertungen:** Mit sehr vielen Rollen und Sorten hält die Seite die App nicht mehr sekundenlang auf.
- **Storno nach Teilzahlung:** Stellst du die Rechnung neu, rechnet sie das schon gezahlte Geld an und verlangt nur den Rest.
- **Filament zurückbuchen:** Liegt auf einer Rolle mehr als ihr Nenngewicht, kappt die App sie dabei nicht mehr.
- **Rechnungsfuß:** „Kontoinhaber“ statt „Bank“.
- **Rechnung per E-Mail:** Die Werkstatt schickt nur an die Adresse des Kunden. Schickt ein Admin sie woandershin, steht das im Protokoll.
- **Gäste:** Ein anderer Gast am selben Gerät sieht den angefangenen Wunsch nicht mehr. Löschst du einen Gast, bleiben deine eigenen Dateien im Druckordner.
- **Sicherung:** Vor dem Herunterladen der Datenbank sagt die App, dass die Datei nicht verschlüsselt ist. „Alles als ZIP“ enthält keine Zugangsdaten aus Adressen mehr.
- **Passwort zurücksetzen:** `--reset-password` nennt die API-Schlüssel, die weiter gelten. `--revoke-api-keys` widerruft sie.
- **Telegram:** Schaltest du die Steckdose im Chat, steht das im Protokoll.
- **P3C und H3C:** Externe Fächer erkennt die App beim Drucken als extern. An einem echten Gerät nicht geprüft.
- **Kamera:** Die Meldung nennt jetzt die richtigen Modelle.
- **Hilfe zu Druckermeldungen:** „Hilfe im Bambu-Wiki“ läuft nicht mehr ins Leere, auch bei älteren Einträgen. Du landest auf der Seite zum Code oder, wenn Bambu keine hat, in der Übersicht mit Suchfeld.
- **Dieser Druck:** Meldungen stehen jetzt beim Drucker, der sie geschickt hat. Bei mehreren Druckern standen sie vorher teils beim falschen.
- **Druck gestartet:** Sieht die App zuerst das alte Druckende und dann den laufenden Druck, steht dort jetzt „Druck gestartet“.
- **Bauraum:** P1P, P1S, A1, A1 mini und A2L haben keinen Fühler dafür. Die App zeigt dort keine Temperatur mehr an.
- **Druckerzeichnung:** Wärmewellen siehst du nur noch bei Druckern mit Bauraumheizung, während sie heizt.
- **Druckdatei nicht gefunden:** Die Meldung sagt dir, wo die App sucht und was du tun kannst.
- **Benutzer löschen:** An Druckersperren, Reparaturen und Reset-Links steht danach „gelöschtes Konto“ statt des Namens.
- **Gäste löschen:** Steht an einem Unkostenbeitrag seiner Projekte nur der Name des Gasts, entfernt die App ihn jetzt auch. Längere Notizen mit dem Namen findest du über die Namenssuche.
- **Monatsbericht:** Er zählt bei den Zahlungseingängen keine Rechnung mehr mit, deren Zahlung du im selben Monat wieder zurückgenommen hast. Die Summe stimmte schon.
- **„Nur ansehen“:** Diese Konten und lesende Schlüssel bekommen über die Vorschau des Bots keine Beträge mehr.
- **Bestellvorschlag:** Er steht auch mit Tausenden Rollen sofort da.
- **Fehlermeldungen in den Einstellungen** nennen das Feld jetzt immer beim deutschen Namen.
- **Auskunft:** Die Auskunft für Gäste und Kunden nennt jetzt auch die Unkostenbeiträge ihrer Projekte.
- **HTTPS unter Linux:** Beim Wechsel des Namens behält das Skript die alte Adresse mit ihrem Zertifikat.
- **Docker:** Nimmst du das Abbild mit Jahr und Monat (zum Beispiel `2026.12`), bekommst du jetzt auch eine zweite Version vom selben Tag.
- **Rolle mit unbekanntem Rest:** Warteschlange und Projekt sagen jetzt „Rest unbekannt“. Vorher stand dort „0 g da“. „Reicht die Rolle?“ sagt es auch.
- **Uhrumstellung:** Ruhezeiten und PV-Fenster gelten auch an diesen Tagen zur eingestellten Uhrzeit. Vorher lagen sie teils eine Stunde daneben.
- **Trocknen im AMS:** Ein Neustart der App (zum Beispiel beim Update) verliert den Lauf nicht mehr. Endet er, während die App aus ist, steht im Verlauf „Ende nicht gesehen“, und gezählt wird er nur, wenn die App lange genug zugesehen hat.
- **Druckdatei am Wunsch mit mehreren Farben:** Die Datei ersetzt jetzt nur den Merkposten, bei dem du sie verknüpfst. Vorher zählte die App alle Drucke für die erste Farbe.
- **Abholbereit und Nachdruck:** Kommen bei einem gedruckten Wunsch wieder offene Teile dazu oder setzt du ihn auf „angenommen“ zurück, ist der Haken „abholbereit“ weg. Vorher bekam der Gast nach dem nächsten Druck sofort „abholbereit“.
- **Zwei Drucker am selben Eintrag:** Die Warteschlange zählt jetzt jeden laufenden Druck. Vorher plante sie einen Druck zu viel ein.
- **Belegarchiv:** Die Uhrzeit steht in der Zeitzone der App.
- **Bilder an Wünschen:** Eine abgeschnittene Bilddatei lehnt die App ab.
- **Knopf am Drucker:** „Verbinden“ steht dort nur noch, wenn der Knopf die Verbindung einrichtet.

### Für Entwickler
- Neu: `tools/windows/update-helper/` (Helfer, eigene Signaturprüfung, Windows-Aufgabe), `lib/core/update-helper-windows.js`, `tools/windows/setup-check-helper.ps1`.
- `tools/release-sign.mjs` signiert Paket und Windows-Setup in einem Aufruf. Ein Release hat zwei Dateien mehr: `layerholm-setup.txt` und `layerholm-setup.txt.sig`.

## 27.12.2026: Problem melden, Drucker ausschalten, Düse ohne Chip

### Das ändert sich für dich
- **Neu: Drucker aus- und einschalten.** Auf der Drucker-Seite schaltest du als Admin jetzt mit einem Knopf die Steckdose des Druckers. Dafür schaltest du zuerst unter *Einstellungen › Funktionen* „Drucker aus- und einschalten“ ein. Die App fragt jedes Mal nach. Druckt der Drucker noch, trocknet eine Mehrfarb-Einheit oder ist ein Heizer heiß, lässt sie ihn an. An einem echten Gerät haben wir den Knopf noch nicht geprüft.
- **Für eigene Skripte mit Admin-Anmeldung:** `POST /api/printer/power` schaltet nur noch, wenn du diese Funktion eingeschaltet hast. Sonst antwortet die App mit `403`. API-Schlüssel dürfen Steckdosen weiterhin nicht schalten.
- **Falsche Düse auf der Drucker-Seite:** Für eine Düse ohne Chip schickt der Drucker „N/A“ statt einer Seriennummer. Die App hielt das für eine Nummer und zeigte nach dem Wechsel weiter den Namen der alten Düse. Jetzt steht dort die Düse, die du eingetragen hast. Ein gespeichertes „N/A“ entfernt die App beim Start.
- **Düse gewechselt, Drucker meldet noch die alte:** Die Drucker-Seite zeigt deinen Eintrag und darunter klein, was der Drucker noch meldet.
- **„Problem melden“ schneller finden:** Unter *Mehr* gibt es dafür jetzt eine eigene Seite, am PC auch in der Leiste links. In der Hilfe stehen die Knöpfe oben, und „Zur Seite“ führt direkt zu ihnen.
- **Live-Ansicht zeigt deinen Rest:** Hattest du das Restgewicht einer Bambu-Rolle angepasst, zeigte die Live-Ansicht weiter den Schätzwert des AMS. Jetzt steht dort der Wert aus der App. Weichen beide deutlich ab, wählst du „App-Wert behalten“ oder „AMS-Wert übernehmen“.
- **H2D ohne Düsenwechsler:** Beim H2D konnte ein „Düsenwechsler (rechts)“ erscheinen, den nur der H2C hat. Die App richtet sich jetzt nach dem Modell, das du beim Drucker eingestellt hast.
- **P3C und H3C mit allen Druckköpfen:** Die App hielt die Köpfe für Fächer eines Düsenwechslers und zeigte nur sechs. Jetzt stehen dort alle 7 beim P3C und alle 9 beim H3C, jeder als eigenes Werkzeug. An einem echten Gerät haben wir das noch nicht geprüft.
- **AMS heißen A, B, C:** Wie in Bambu Studio, zum Beispiel „AMS 2 Pro A“ statt „AMS 2 Pro 1“. Die App benennt beim Update auch vorhandene Einheiten um, wenn sie so nummeriert heißen. Andere Namen bleiben. Das AMS 3P und das AMS 3H tragen keine Nummer mehr, vorher stand dort zum Beispiel „AMS 3P 34“.
- **Aufgeklappte Liste bleibt offen:** Die Liste der noch nicht zugeordneten Hotends klappt nicht mehr nach einigen Sekunden von selbst zu.
- **Fach im Fenster „Restgewicht“:** Dort steht jetzt, wo die Rolle liegt.
- **Drucker ausgetauscht:** Trägst du bei einem Bambu-Drucker eine andere Seriennummer ein, vergisst die App die Daten des alten Geräts. Vorher blieben zum Beispiel AMS und externe Fächer eines P3C beim H2D stehen, und die App legte ein gelöschtes AMS wieder an.
- **Jede Seriennummer nur einmal:** Trägst du die Seriennummer eines anderen Druckers ein, lehnt die App sie ab und nennt den Drucker.
- **Externe Spulen ohne Gehäuse:** Bei Druckern mit zwei externen Spulen zeichnete die App ein AMS darum herum. Jetzt hängt jede Spule frei an ihrem Halter.

## 26.12.2026: Sicherheitsprüfung vor der Beta

### Das ändert sich für dich
- **„Nur ansehen“ sieht weniger Beträge:** Kaufpreise von Kleinteilen, Kosten von Reparaturen und Wartungen und die Preise von Ersatzteilen bleiben jetzt verborgen, auch für API-Schlüssel mit Leserecht. Admin und Werkstatt sehen sie weiter.
- **Telegram-Gruppe:** Das ntfy-Thema, die Mailadresse für Meldungen und die Telegram-Chats liest über diesen Weg nur noch ein Admin.
- **Windows deinstallieren:** Liegt deine Modell-Bibliothek in einem Ordner mit eigenem Namen außerhalb des Datenordners, löscht die Deinstallation dort keine Ordner mehr, die nur eine Nummer als Namen tragen. Sonst hätte sie auch ein Fotoarchiv mit Ordnern wie „2024“ getroffen. Die Modelle bleiben liegen, das Skript nennt dir den Ordner.
- **„Rückgängig“ und Wareneingang:** Der Server prüft jetzt auch hier Datum, Zahl und Text, bevor er sie speichert.
- **Import aus Spoolman:** Eine präparierte Datei konnte über Spaltennamen in den laufenden Server eingreifen. Solche Spalten überspringt der Import.

## 26.12.2026: Kamerabild auf der Druckerseite

### Das ändert sich für dich
- **📷 Kamerabild:** Unter der Zeichnung des Druckers holst du jetzt mit einem Knopf ein aktuelles Bild. Es erscheint im gezeichneten Drucker an der Stelle deiner Druckfigur, ein Tipp darauf zeigt es groß. Nach einer Minute kommt die Figur zurück. Erst dann ist der Knopf wieder frei, damit die Kamera nicht zu viele Abrufe bekommt.

## 26.12.2026: Langsame Kamera

### Das ändert sich für dich
- **Kamera der H2- und X1-Reihe:** Manchmal braucht der Drucker fast eine halbe Minute für ein Bild. Die App gab nach 20 Sekunden auf und meldete „antwortet nicht“, im Zeitraffer fehlten dann alle Bilder. Jetzt wartet sie bis zu 55 Sekunden, solange Daten kommen. Reicht auch das nicht, sagt sie, dass die Kamera zu langsam ist.

## 26.12.2026: „Auf einen Blick“ ohne Lücken

### Das ändert sich für dich
- **Kacheln rücken auf:** Neben einer langen Kachel blieb bisher Platz leer. Jetzt rutscht jede Kachel in die Spalte, in der oben als Nächstes Platz ist. Deine Reihenfolge gilt weiter, auf dem Handy bleibt es eine Spalte.

## 26.12.2026: Windows-Setup direkt nach dem Entfernen

### Das ändert sich für dich
- **Neu installieren gleich nach dem Entfernen:** Windows räumt den alten Ordner manchmal noch einen Moment lang weg. Das Setup brach dann ab und behauptete, andere Benutzer dürften dort Dateien ändern. Jetzt wartet es bis zu zehn Sekunden. Klappt es danach nicht, sagt es, dass es den Ordner gerade nicht prüfen kann.

## 26.12.2026: Neue Gäste nach einer eingespielten Sicherung, Ersatzteil bei der Wartung

### Das ändert sich für dich
- **Sicherung nach einem Datenbank-Schaden:** War die Sicherung älter als die Löschung eines Gasts, konnte der nächste eingeladene Gast dessen Nummer bekommen. Die App hielt ihn dann für gelöscht und entfernte ihn aus der Pforte. Jetzt vergibt sie Nummern gelöschter Gäste, Wünsche und Kunden nicht noch einmal.
- **Wartung „Erledigt“ mit Ersatzteil:** Hast du das Kleinteil inzwischen auf einem anderen Gerät zusammengeführt oder das Set aufgeteilt, bucht die App jetzt vom richtigen Teil ab und nennt es. Bisher blieb der Bestand gleich, und du sahst nur „Eingetragen“.

## 26.12.2026: Hinweis beim Annehmen eines Druckwunschs

### Das ändert sich für dich
- **„Als Projekt annehmen“:** Der Hinweis unter dem Wunsch versprach einen Platz in der Warteschlange. Die App legt dabei aber nur ein Projekt an. Jetzt steht es dort richtig.

## 26.12.2026: Älterer Stand der Pforte, Gastnamen im Protokoll, „Nur ansehen“

### Das ändert sich für dich
- **Gast-Pforte auf einem älteren Stand:** Spielst du den Datenordner der Pforte aus einer Sicherung oder einem Snapshot zurück, konnten sich gelöschte und gesperrte Gäste wieder anmelden. Jetzt vergleicht die App die Pforte mit ihrer Liste: nach dem Start, nach einer Unterbrechung, beim Neuaufbau und sonst alle fünf Minuten. Sie sperrt, befristet und löscht dort, was bei dir schon so ist, schließt alte Einladungs- und Reset-Links und stellt den Zugang von außen so streng ein wie gewählt. Lockerer macht sie nichts. Jeder Eingriff steht mit der Nummer des Kontos im Ereignisprotokoll.
- **Passwörter nach dem Zurückspielen:** Die Pforte nimmt dann wieder die Passwörter und zweiten Faktoren von damals an. Die App kann das nicht ändern. Kennt jemand ein altes Passwort, sperre den Gast oder setze seinen Zugang zurück.
- **Bericht beim Neuaufbau:** Er nennt, was die App in der Pforte gesetzt hat und wo die Pforte strenger ist. Bisher stand dort „Es gilt die Liste der App“, ohne dass die App die Pforte änderte.
- **Gastnamen im Protokoll:** Die Zeilen zum Reset-Link und zum Wunsch, den du für einen Gast einträgst, nennen nur noch die Nummer des Gasts. Löschst du einen Gast, verschwinden auch die alten Zeilen mit seinem Namen in Klammern.
- **Rolle „Nur ansehen“:** Statt des Titels eines Druckwunschs sieht sie jetzt „Druckwunsch 12“. Namen von Projekten aus angenommenen Wünschen bleiben.

## 26.12.2026: Zwei Geräte bei Restgewicht und Inventur

### Das ändert sich für dich
- **Restgewicht, „Verbrauch abziehen“:** Hat der Drucker oder ein anderes Gerät inzwischen etwas gebucht, zieht die App deinen Verbrauch jetzt vom aktuellen Rest ab. Bisher rechnete sie mit dem Rest von beim Öffnen und überschrieb die Buchung.
- **Restgewicht einer Rolle, die inzwischen verbraucht ist:** Die App sagt es dir und holt die Rolle nur auf deine Zusage zurück ins Lager.
- **Inventur, „Hierher“ und „Ist zurück“:** Hat jemand die Rolle inzwischen umgeräumt, verliehen oder in die Mehrfarb-Einheit gelegt, fragt die App nach. Bisher schrieb sie ohne Frage darüber.
- **Einkauf, „Rollen im Set“ beim zweiten Shop:** Änderst du das Feld zweimal hintereinander, meldet die App keine fremde Änderung mehr.
- **Kleinteile zusammenführen:** Hängt an dem Teil eine Wartung, bucht „Erledigt“ jetzt vom neuen Teil ab. Bisher ging die Verbindung verloren. Das gilt auch, wenn du ein Set ganz aufteilst.
- **Hotend an einem Drucker außer Betrieb:** Das Fenster zeigt Düsenwechsler und Fach weiter an. Bisher blendete es beides aus.
- **Spoolman-Schnittstelle, Verbrauch in der Auswertung:** Meldet Klipper den Verbrauch schon während des Drucks und du buchst den Druck danach auf dieselbe Rolle, zählt die App ihn jetzt auch dann nur einmal, wenn du den Rest der Rolle nicht kennst oder die Rolle dabei leer wird.
- **Nach einem Schaden an der Datenbank:** Die App startet leer und bietet deine Sicherungen an. Sie sichert den leeren Stand nicht mehr. Bisher stand er als neueste Sicherung ganz oben in der Liste.
- **Debian 13:** Ohne Gast-Pforte lädt der Virenscanner keine Signaturen mehr. Bisher holte ein Zeitplan des Pakets sie einmal am Tag.
- **Druckwünsche, lange Liste:** Die App zeigt alle offenen Wünsche. Bisher hörte die Liste nach den 500 neuesten auf, erledigte mitgezählt. Von den erledigten siehst du weiter die 500 neuesten.
- **Windows-Setup:** In der Voreinstellung dürfen jetzt alle Benutzer des PCs Dateien im Druckordner ablegen, wie bisher schon in der Bibliothek. Vorher durften das nur Administratoren.

## 26.12.2026: Land im Absender der Rechnung

### Das ändert sich für dich
- **Rechnungsangaben, Land:** Du kannst das Land jetzt ausschreiben, „Österreich“ wird zu AT und „Schweiz“ zu CH. Bisher nahm die App die ersten zwei Buchstaben, und in der E-Rechnung stand ein falsches Land. Ein unbekanntes Land lehnt die App ab.
- **Dein Absender liegt nicht in Deutschland?** Prüf das Feld einmal unter *Einstellungen › Rechnungen & Angebote*.

## 26.12.2026: Druck ohne Datei erfassen, „Druckordner“ statt „Freigabe“

### Das ändert sich für dich
- **Druck erfassen:** Findet die App in der Datei vom Drucker keine passende Platte, konntest du den Druck dort nicht erfassen. Jetzt steht auf der Karte „Von Hand erfassen“. Ganz ohne Datei heißt der Knopf wie bisher „Ohne Datei erfassen“.
- **Druck erfassen, leere Platte:** Nennt die Datei kein Filament, beginnt das Formular mit einer leeren Zeile.
- **Druckordner:** Der Ordner für Druckdateien heißt in der App jetzt auf jedem System so, der Knopf heißt „In den Druckordner“. Eine Netzwerkadresse zeigt die App nur, wenn es die Freigabe gibt, also unter Linux, Proxmox und Home Assistant. Unter Windows und Docker stand dort bisher eine Adresse, die nicht ging.

## 26.12.2026: Hinweise passen zu deinem Konto

### Das ändert sich für dich
- **Nur ansehen:** Die App bietet dir „Druck erfassen“ nicht mehr an, auch nicht als Reiter beim Drucker oder als Zahl am Menü.
- **Nur ansehen, Drucker und Kosten:** Der Kostenrechner und die Karte „Steuerung“ fallen weg. Dort gab es für diese Rolle nichts zu bedienen.
- **Ohne Admin-Rechte:** Führt ein Hinweis in die Einstellungen, steht jetzt dabei, dass ein Admin das erledigt.
- **E-Mail-Adresse für Meldungen:** Die sieht nur noch der Admin.
- **Zwei Geräte:** Hat jemand inzwischen eine Wartung als erledigt eingetragen oder bei einem Druckwunsch „Fertig bis“ geändert, fragt die App, bevor du darüber speicherst.
- **Zwei Geräte, Geld:** Du hast Zahlung, Rückzahlung, Gutschrift, Storno oder Mahnung offen und jemand bucht in der Zwischenzeit etwas? Die App bucht dann nicht, sagt warum und du prüfst die neuen Zahlen.
- **Zwei Geräte, Lager:** Dasselbe gilt beim Zusammenlegen, beim Ersatzteil für eine Reparatur und bei „Zurück in den Zulauf“. So entsteht nichts doppelt.
- **Zwei Geräte, Knöpfe mit einem Tipp:** Bei „Verbraucht“, „Heute getrocknet“, „Zurück“, „Herausnehmen“, „Gedruckt“ oder beim Verschieben eines Auftrags schaut die App zuerst nach, ob jemand inzwischen etwas geändert hat. Wenn ja, fragt sie nach oder sagt dir Bescheid. Sonst bleibt alles wie bisher, auch ohne Verbindung.

## 26.12.2026: Erprobte Geräte und Netzwerkfreigabe im Status

### Das ändert sich für dich
- **USB-Scanner:** Er ist an echtem Gerät erprobt, der Hinweis fällt weg. Bluetooth-Scanner tragen ihn weiter.
- **Notfall-Knopf und eigene Trockner:** Der Notfall-Knopf „Alle Drucker aus“ und eigene Filamenttrockner an einer Steckdose sind nicht an echtem Gerät geprüft. Das steht jetzt beim Funktionsschalter, in der Hilfe und im Handbuch.
- **Mehr › Status:** Läuft auf dem Rechner ein Samba ohne die Freigabe für Druckdateien, nennt die Zeile keine Adresse mehr und sagt das.

## 26.12.2026: Rückgängig und Zurückholen

### Das ändert sich für dich
- **Löschen und Zurückholen:** Egal in welcher Reihenfolge du Drucke und Rollen zurückholst, Restmenge und Verbrauch stimmen danach wie vorher. Auch eine Rolle im Papierkorb bekommt das Filament eines gelöschten Drucks gutgeschrieben.
- **Verbrauch im richtigen Monat:** „Rückgängig“ lässt den Verbrauch in dem Monat, in dem du ihn gebucht hattest. Als getrocknet markiert und zurückgenommen, steht nichts mehr im Trocknungsprotokoll.
- **Was schon im Papierkorb liegt:** Auch Drucke, die du vor diesem Update gelöscht hast, holst du mit richtiger Restmenge zurück.
- **Schon vergeben:** Gibt es den Namen eines gelöschten Lagerorts oder die Seriennummer einer Düse wieder, sagt dir die App, was du zuerst ändern musst. Deckel, Chip, Fach, Platz im Drucker und eingelegte Druckplatte behält der neue Besitzer. Das Zurückgeholte kommt ohne und die App sagt es.
- **Angebrochen und ins Fach gelegt:** „Rückgängig“ macht eine Rolle im Fach nicht wieder „neu“.
- **Mehrfarb-Einheit gelöscht:** „Rückgängig“ bringt Status und Gramm zurück, die Rolle liegt dann im Lager.
- **Inventur:** „Rückgängig“ nimmt auch das Einsortieren und Umlagern zurück.
- **Endgültig löschen:** Den Knopf am Eintrag und *Papierkorb leeren* sieht nur noch ein Admin. Konten für Werkstatt und Nur ansehen durften das schon vorher nicht und bekamen eine Fehlermeldung.
- **Meldungen:** Der Grund bleibt stehen, auch wenn du noch keine Mehrfarb-Einheit angelegt hast. Nach einem Neustart sagt die App beim Düsenwechsel, dass „Rückgängig“ nicht mehr geht.

## 26.12.2026: Passwort zurücksetzen, Zurückspielen und Deinstallieren

### Das ändert sich für dich
- **Passwort vergessen:** Unter Linux und Docker zeigt der Befehl zum Zurücksetzen den neuen Einrichtungscode gleich an. Unter Windows legt Layerholm ihn beim nächsten Start an.
- **Zurückspielen:** Alte Fehlermeldungen zum Netzlaufwerk kommen nicht mehr wieder. Beim Hinweis zu Fotos und Clips schaut die App nach, welche Sicherungen auf dem Netzlaufwerk liegen.
- **Meldungen nach dem Zurückspielen:** Schon Gemeldetes meldet die App nicht noch einmal, und alte wartende Nachrichten gehen nicht raus. Auch beim Umzug auf einen neuen Rechner kommt mit, was schon gemeldet war.
- **Rauchmelder und Trockner:** Ein laufender Alarm und ein laufender Trockner bleiben beim Zurückspielen so, wie sie gerade sind.
- **Home Assistant:** Die Befehle in der Anleitung finden den Container des Add-ons selbst.
- **Windows:** Nach dem Deinstallieren der Fassung aus der Release-Datei ist auch der Programmordner weg. Hast du eigene Dateien hineingelegt, bleibt er.
- **Windows, Reparieren:** Führst du dasselbe Setup noch einmal aus, bleibt die Fassung davor für den Rückweg erhalten.
- **Docker:** Die Anleitung sagt, dass du den Befehl `docker tag` nur einmal je neuer Fassung eingibst, damit der Weg zurück erhalten bleibt.

## 26.12.2026: Emojis im PDF und Hinweis zu MQTT

### Das ändert sich für dich
- **Rechnungen und Angebote als PDF:** Steht ein Emoji in einem Namen, lässt Layerholm es im PDF weg. Vorher standen dort Fragezeichen.
- **Home Assistant über MQTT:** Mit TLS verschlüsselt Layerholm die Verbindung, prüft aber das Zertifikat des Brokers nicht. Das steht jetzt neben der Einstellung.

## 26.12.2026: Meldungen, alte Bot-Knöpfe und doppelt gezählter Verbrauch

### Das ändert sich für dich
- **Verbrauch von Klipper, OctoPrint und Co.:** Hat Layerholm einen Druck selbst gebucht, zieht die Meldung deines Druckers das Filament nicht ein zweites Mal ab. Die App erkennt den Drucker auch, wenn du seine Adresse anders geschrieben hast, mit oder ohne Port.
- **Verbrauch, wenn du erst später buchst:** Was dein Drucker während des Drucks schon abgezogen hat, rechnet Layerholm beim Buchen an. Jedes Gramm geht nur einmal von der Rolle ab, auch nach einem Neustart. Hast du die Rolle dazwischen gewogen, zählt dein Gewicht.
- **Alte Knöpfe in Telegram:** Hast du einen Druck schon bewertet, ändert ein alter Knopf nichts mehr. Der Bot nennt dir, was gespeichert ist. Ändern kannst du es in der App unter *Drucke*. Klappt das Buchen nicht, bleiben die Knöpfe stehen.
- **ntfy, E-Mail und Webhooks:** Diese Meldungen sprechen nicht mehr von Knöpfen, die es dort nicht gibt.
- **Neuer Webhook:** Wählst du eine einzelne Meldung, verschwindet der Haken bei *Alle*. Du siehst, was die App speichert.
- **Verliehene Rolle im Drucker:** Die Meldung nennt keinen Namen mehr. An wen du sie verliehen hast, steht in der App.
- **Heiz-Warnung:** Zieht schon ein Drucker mehr als deine Watt-Grenze, spricht die Meldung von einem Drucker.
- **Leerlauf in der Ruhezeit:** Druckt der Drucker wieder oder ist er aus, bekommst du den wartenden Hinweis nicht mehr.
- **Links:** Meldungen zu Rauchmelder, Notaus, Trockner, Abschaltung, Drucker-Zertifikat und Gast-Pforte führen zur passenden Seite.
- **Kleine Fehler im Text:** keine doppelten Punkte mehr, Stunden mit Komma.

## 26.12.2026: Ungeprüftes gekennzeichnet, Hilfe zu jeder Seite und kleine Korrekturen

### Das ändert sich für dich
- **Ungeprüft steht dabei:** Waage mit Chip ab Firmware 2.8, Tasmota-, FRITZ!DECT- und Home-Assistant-Steckdosen, automatisches Ausschalten, Heiz-Warnung, Statuslicht, Wandanzeige, Rauchmelder und das Abbuchen beim Creality CFS tragen den Hinweis in der App, der Hilfe und den Heften.
- **Rechnungen sind Beta:** Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater.
- **Hilfe:** Der ?-Knopf öffnet jetzt auf jeder Seite ein passendes Thema. Neu ist das Thema zur Buchhaltung.
- **Druckkosten:** Jahres- und Monatsrückblick nennen alle Bestandteile, so geht die Summe auf.
- **Wartung:** Eine nie erledigte Aufgabe zeigt „noch nie erledigt“.
- **Mahngebühr:** Die Fehlermeldung bei zu hoher Gebühr sagt den Grund einmal und kurz.

## 26.12.2026: Lagerorte umbenennen, Inventur, Einkauf und alte Etiketten

### Das ändert sich für dich
- **Lagerort umbenennen:** Der neue Name gilt jetzt überall, auch für Hotends, Kleinteile, Inventur-Verlauf, Zulauf und Papierkorb. Auch Entwürfe und Filter auf deinem Gerät ziehen mit. Die Luftfeuchte steht sofort unter dem neuen Namen.
- **Inventur:** Vor jeder Buchung prüft die App, ob es den Lagerort noch gibt und wie er heißt. Hast du ihn gelöscht, bucht sie nichts dorthin und sagt dir das.
- **Einkaufszettel in den Wareneingang:** Übernimmst du ihn zweimal, bleibt jeder Posten einmal da, mit deinen Änderungen.
- **Gekaufte Kleinteile:** Du kannst einen Posten nur einmal ins Lager buchen. Ein zweites Gerät bekommt eine Meldung.
- **Alte Kleinteil-Etiketten:** Sie öffnen wieder das Kleinteil. Ein NFC-Aufkleber mit so einem Link zeigt es ebenfalls.
- **Jetzt bestellen und Preise:** Die App vergleicht und zeigt den Preis je Rolle. Den Gesamtpreis siehst du weiter in der Liste.
- **Neuer Shop-Link:** „Rollen im Set“ springt auf 1. Verkauft der neue Shop wieder ein Set, trägst du die Zahl ein.

## 26.12.2026: E-Rechnung, Mail-Fenster und Listen

### Das ändert sich für dich
- **E-Rechnung ohne USt-IdNr.:** Hast du nur eine Steuernummer, ist das ZUGFeRD jetzt gültig.
- **XRechnung fehlt etwas:** Geht ZUGFeRD trotzdem, rät die Meldung dazu, und das Mail-Fenster wählt es vor.
- **Mail senden:** Das Fenster sagt, dass die Mail unterwegs ist. Brichst du ab und öffnest ein anderes, bleibt das offen. Das gilt auch für Fenster, die speichern oder löschen.
- **Adressen mit Umlauten:** `müller.de` kommt beim Mailserver richtig an. Umlaute vor dem @ lehnt die App mit einer Erklärung ab.
- **Lange Texte:** Beim Kürzen bleibt kein halbes Emoji mehr übrig.
- **Alles als ZIP:** Jedes Blatt und jede CSV-Datei hat einen deutschen Namen. Die LIESMICH nennt die alten Namen.
- **Jahresliste:** Sie sagt, wenn Beispieldaten darin stehen.
- **Tafel:** Schiebst du einen Auftrag aus „Abgeholt / verschickt“ zurück, ist er wieder offen.
- **Kleine Fehler:** Ein Kalender mit API-Schlüssel kann „Fertig bis“ ändern, auch ohne Gäste-Pforte. Konnte die App eine Liste nicht laden, fragt sie beim nächsten Mal neu. Auf der Kundenseite steht, was zu „Offen“ zählt.

## 26.12.2026: Gelöschtes bleibt sichtbar, Einrichtung und Rückblicke

### Das ändert sich für dich
- **Gelöschtes in Fenstern:** Hast du eine Rolle, Platte, ein Projekt, einen Kunden oder ein Kleinteil gelöscht, zeigt das Fenster das als eigenen Eintrag („gelöschte Rolle“). Bisher zeigte es den ersten Eintrag der Liste, und beim Speichern buchte ein Druck auf eine fremde Rolle um.
- **Beispieldaten entfernen:** Aus deinen Drucken verschwindet der Anteil der Beispielrollen, Gramm und Kosten stimmen danach wieder.
- **Beispieldaten laden:** Die Rückfrage kommt jetzt auch bei nur einem eigenen Eintrag. Die Zahl der Beispieleinträge sinkt, wenn du welche löschst.
- **Einrichtung, Gäste:** Deine Wahl „Nur im Heimnetz“ oder „Auch von außen“ speichert die App. Vor dem Öffnen nach außen fragt sie nach. Fehlt die Gast-Pforte, sagt sie das und führt dich zur Seite „Gäste“.
- **Einrichtung, erste Rolle:** Die Karte für die erste Rolle erscheint auch, wenn du schon im Lager bist.
- **Zweites Gerät bei der Einrichtung:** Hat ein anderes Gerät das Konto schon angelegt, zeigt die Seite gleich die Anmeldung.
- **Monats- und Jahresrückblick:** Unter den Kosten stehen alle Kostenarten, sie ergeben zusammen die Summe.
- **Ungesehenes Ende:** Hat die App das Ende eines Drucks nicht gesehen, ist im Druckfenster kein Ergebnis vorgewählt. Du wählst es vor dem Speichern.
- **Projektgruppen:** In der Zeile einer Gruppe siehst du, wie viele Drucke du noch nicht bewertet hast. Als Fehldruck zählen sie nicht.
- **Druckwunsch mit ungeprüfter Datei:** Beim Übernehmen in die Bibliothek fragt die App jetzt, ob du der Datei vertraust. Bisher kam nur eine Fehlermeldung.

## 26.12.2026: Ohne AMS keine Frage danach

### Das ändert sich für dich
- **Rolle anbrechen ohne AMS:** Hast du keine AMS angelegt, kommt danach keine Meldung mehr, dass eine fehlt. Sie konnte „Rückgängig“ verdecken.

## 26.12.2026: Umziehen und Import

### Das ändert sich für dich
- **Umzugspaket einspielen:** Ist das Paket verschlüsselt, fragen die Einstellungen jetzt nach Passwort oder Wiederherstellungscode. Ist die Verschlüsselung an und das Paket unverschlüsselt, warnt dich die App und spielt es nach deinem Ja ein. Das gilt auch für die Kopie auf dem NAS.
- **Abbrechen:** Brichst du eine Nachfrage ab (Passwort beim Zurückspielen, Beispieldaten, Material abbuchen), geht der Knopf wieder.
- **Doppelt getippt:** Beim Zurückspielen vom NAS und beim Einspielen eines Pakets startet Layerholm den Vorgang nur einmal.
- **Nach dem Import:** Du bleibst in den Einstellungen, auch beim Zurücknehmen. Neue Drucker stehen dort sofort.
- **Drucke exportieren:** Die Liste hat jetzt die Spalte „Notiz“. Liest du sie wieder ein, bleiben deine Notizen, wie sie sind.
- **Was nicht mitkommt:** Papierkorb und Änderungsprotokoll übernimmt Layerholm aus keinem Paket. Die Meldung nach dem Einspielen sagt das, auch bei Paketen vom November.

## 26.12.2026: Drucke ohne gesehenes Ende und Auswertungen

### Das ändert sich für dich
- **Noch nicht bewertet:** Druckarchiv und Bibliothek zählen so einen Druck nicht mehr als Fehldruck. Auch die Fehldruck-Zahlen in Verlauf, Auswertung und Druckstatistik lassen ihn aus, und die Druckstatistik nennt ihn daneben.
- **Ende nicht gesehen:** Erfasst du so einen Druck, ist kein Ergebnis vorgewählt. Du wählst, wie er ausging.
- **Notiz:** Nach dem Bewerten verschwindet der Hinweis „Sieh bitte nach“. Deine eigenen Notizen bleiben.
- **Auswertung:** Die Prozentzahl beim Ausschuss steht neben den Gramm, auf die sie sich bezieht. Unbewertete Gramm stehen für sich.
- **Falsches Material:** Passt das Material nicht, warnt die App beim Start deshalb und schreibt nicht auch noch „Filament wird knapp“ dazu.
- **Diagramme:** Zwei Linien tragen nicht mehr dieselbe Zahl. Bei mehr als einem Jahr steht das Jahr am Monat.
- **Kleines:** „2 Fehldrucke“ statt „2 Fehldruck“. Am Handy bleibt der Druckername im Jahresrückblick ganz.

## 26.12.2026: Änderungen von Gästen gehen nicht mehr verloren

### Das ändert sich für dich
- **Gäste-Pforte:** Änderte ein Gast seinen Wunsch genau in dem Moment, in dem die App ihren Stand schickte, kam die Änderung selten nie an. Jetzt holt die App sie ab. Aktualisiere dafür auch die Pforte.

## 25.12.2026: Jedes Etikett scannen, Inventur, Shop-Links und Mails in Fremdwährung

### Das ändert sich für dich
- **Etiketten scannen:** Kamera, „Mehrere Fotos“, Handscanner, NFC und Tippfeld lesen jedes Etikett der App, auch alte geklebte. Ein Sorten-, Druck- oder Kleinteil-Etikett zählt in der Inventur nicht als Rolle, die App sagt dir, was du stattdessen scannst.
- **Kleinteil-Etiketten:** Der Scan öffnet jetzt das Kleinteil.
- **Inventur:** Benennst du den Lagerort währenddessen um, geht die Inventur mit. Löschst du ihn, sagt dir die App das und du brichst ab. Eine Rolle, die du zusätzlich findest, zählt als hier.
- **Neuer Shop-Link:** Preis, Titel, Verfügbarkeit und Verlauf des alten Shops verschwinden.
- **Sets aus der Shop-Suche:** Steht „4 x 1 kg“ oder „3 Rollen“ im Titel, rechnet die App mit Packungen. Der Preisverlauf zeigt Preise je Rolle. Auch Link 2 zeigt den Preis je Kilo.
- **Preis-Ampel bei Sets:** Sie vergleicht den Preis je Rolle im Set mit dem Preis je Rolle deines letzten Kaufs.
- **Preise einer Sorte:** Unter *Mehr › Lager-Werkzeuge › Preise* stehen jetzt auch die geprüften Shop-Preise. Sie fehlten dort bisher ganz.
- **Wiegen beim Einlagern:** Den Haken „Wiegen?“ sieht jetzt auch die Werkstatt, wenn sie eine Rolle aus dem AMS nimmt.
- **Mails in Fremdwährung:** Der Zulauf sagt, dass Euro-Preise fehlen. Vor dem Buchen ohne Preis fragt die App nach.
- **Verbrauch je Woche:** Rollenkarte, Reichweite und Bestellvorschlag rechnen gleich, mit den letzten 60 Tagen.
- **Kleines:** Wunschzettel sagt „mit Versand“ und „ohne Versand“. Die Hotend-Größe aus Bestellmails stimmt. Fachschilder melden einen verdrehten Bereich und ein überfülltes Regal. Die Preisseite einer Probe erklärt, warum sie leer ist.

## 25.12.2026: Umzug, Beispieldaten und Zurückspielen

### Das ändert sich für dich
- **Kosten einlesen:** Zeilen für Rollen aus dem Lager legt der Import nicht mehr an, weil die Datei „Lager“ den Preis jeder Rolle mitbringt. Du kannst Lager und Kosten in beliebiger Reihenfolge einlesen. Liest du nur die Kosten ein, nimm in der Vorschau den Haken bei den Rollen-Zeilen weg.
- **Lager einlesen:** Stehen schon Zeilen für Rollen in deinen Kosten, warnt die Vorschau mit dem Betrag.
- **Alles als ZIP:** Die Mappe enthält die internen Listen für Beispieldaten und Testprojekt nicht mehr.
- **Beispiel-Rechnungen:** Rechnungen, Angebote und Mahnungen zu einem Beispielprojekt tragen den Vermerk „Beispiel, keine echte Rechnung“, auch im PDF, in der E-Rechnung und in der E-Mail. Belege, die du vorher gestellt hast, bekommen ihn nicht nachträglich.
- **Zurückspielen:** Projekte und Kunden, die wegen einer Rechnung bleiben, behalten ihre Beispiel-Markierung. Fehlen einer alten Sicherung die Listen für Rollen-Fotos, Angebots-Fotos oder Wunsch-Teile, leert die App diese Listen und sagt es.
- **Papierkorb:** Ein Beispiel-Eintrag, den du zurückholst, bleibt ein Beispiel.

## 25.12.2026: Assistent, Codes und leere Seiten

### Das ändert sich für dich
- **Assistent:** Er zeigt nach dem Neuladen, was gespeichert ist, und speichert nur, was du antippst oder mit „Weiter“ bestätigst. Mit Esc legst du ihn beiseite. Oben steht dann „Assistent fortsetzen“.
- **Codes und Geheimnisse:** Die Fenster mit Wiederherstellungscode, Ersatzcodes und Webhook-Geheimnis schließen nur noch über ihren Knopf.
- **Startwarnung:** Liegt eine mögliche Rolle mit genug Rest da, heißt die Meldung „Rolle nicht eindeutig“ statt „Filament wird knapp“.
- **Abzeichen:** Entfernst du die Beispieldaten, verschwinden auch die Abzeichen, die nur durch sie kamen.
- **Gramm und Zeit:** Gramm stehen überall mit einer Nachkommastelle, Druckzeiten unter einer Stunde in Minuten.
- **Leere Seiten:** Kosten, Druckarchiv und die Listen in den Einstellungen sagen, was dort hinkommt. Eine Suche ohne Treffer kannst du mit einem Knopf löschen.
- **Gäste:** Der Reiter „Gäste“ steht oben nur noch, wenn die Gast-Pforte an ist oder Gäste gespeichert sind. Die Seite findest du weiter unter Mehr.

## 25.12.2026: „Rückgängig“ lässt neuere Buchungen stehen

### Das ändert sich für dich
- **Rückgängig:** Hat inzwischen ein Druck, ein anderes Gerät, der Bot oder die Waage an der Rolle gebucht, bleibt diese Buchung stehen. Die App nimmt nur zurück, was dabei nichts überschreibt, und nennt den Rest. Das gilt auch für Fächer, mehrere Rollen auf einmal, Häkchen in der Warteschlange, Filament an einem Druck, Drucke aus dem Papierkorb und den zurückgenommenen Import.
- **Zwei Geräte:** Die Zuordnung der Hygrometer und die Leergewichte der Spulen fragen nach, bevor sie einen neueren Wert überschreiben.
- **Nur ansehen:** Reiter, Filter, Farbpalette, die Downloads zur Waage, Etiketten drucken und speichern und „in Kosten ansehen“ sind wieder da. Am Handy zeigt das Fenster zu einem Auftrag „Auftrag öffnen“ statt leer zu bleiben. Im Projekt fehlen die gesperrten Felder Marge und Notiz. Bei einem Drucker ohne Wechseleinheit steht wieder da, welche Rolle in welchem Fach liegt.
- **Nur ansehen und Betriebsdaten:** Dieses Konto bekommt keine Steuernummer, keine USt-IdNr., keine Bankverbindung, keine Anschrift und keine Adressen deiner Geräte mehr.
- **Neu angemeldet:** Ist die Anmeldung abgelaufen, bleiben deine Eingaben auf der Seite stehen. Meldet sich jemand anderes an, lädt die Seite neu.

## 25.12.2026: Noch nicht bewertete Drucke

### Das ändert sich für dich
- **Quoten:** Ein Druck, dessen Ende die App nicht gesehen hat, steht bis zu deiner Bewertung als „noch nicht bewertet“ da. Er zählt weder als gelungen noch als Fehldruck, in Statistik, Jahres- und Monatsrückblick, Monatsbericht, Abzeichen, Messwerten, Export und bei der KI-Anbindung. Verbrauch, Kosten und Druckzeit zählen ihn mit.

## 25.12.2026: Lange Listen laden schneller, lange Namen passen aufs Blatt

### Das ändert sich für dich
- **Viele Spulen und Einträge:** Warteschlange, Hinweise, Einkaufszettel, Druckwünsche und Kundenliste lädt die App jetzt in einem Bruchteil der Zeit.
- **Belege:** Lange Namen, Anschriften und Projektnamen stehen in Rechnung, Angebot, Mahnung, Gutschrift und Storno in mehreren Zeilen und bleiben auf dem Blatt.
- **Sortierung:** Namen mit Ä, Ö und Ü stehen bei A, O und U statt hinter Z.
- **Hinweise beim Start:** Du siehst zuerst die 20 günstigsten Preishinweise. **Alle … ansehen** zeigt den Rest.
- **Druckfenster:** Ein langer Hotend-Name bricht um.
- **Einzahl:** In den Kosten steht „1 Hotend“, beim Gateway-Neuaufbau „1 Versuch“.

## 25.12.2026: Sicherheitsmeldungen sind immer an

### Das ändert sich für dich
- **Sicherheitsmeldungen:** Rauchmelder, Notfall-Knopf und ein Trockner, der sich nicht abschalten lässt, haben eine eigene Meldungsart, die du nicht abschalten kannst. Das gilt sofort, du musst nichts anhaken. Die Meldungen kommen auch in der Ruhezeit und über jeden eingerichteten Weg, auch in die Telegram-Gruppe.
- **Rauchmelder ohne Meldeweg:** Die App sagt dir beim Melder, wenn dich ein Alarm nicht erreichen würde.
- **Webhooks:** Sicherheitsmeldungen gehen an jeden Webhook, unter dem bisherigen Ereignis `hms` und mit dem Zusatz `safety`. Preis-Hinweise, Mindestbestand und fast leere Rollen kommen auch dann an, wenn kein Handy-Weg gewählt ist.
- **Passende Häkchen:** „Trockner ausgeschaltet“ gehört jetzt zu „Trocknen fertig“. Neu erkannte Steckdosen, AMS und Bambu-Rollen, verliehene Rollen, der Druck in der Ruhezeit, Virenfunde und entfernte App-Gäste stehen unter der Art, die sie beschreibt. Prüfe deine Häkchen und die Auswahl für die Telegram-Gruppe.
- **Virenfund:** Die Meldung kommt sofort, auch in der Ruhezeit.
- **Steckdosen:** Nach dem Schalten liest die App die Leistung neu, statt kurz den alten Wert zu zeigen.
- **Testnachricht:** Der Hinweis ohne gewählten Weg nennt auch E-Mail.

## 25.12.2026: Drucker, Fächer und Hotends nach Neustart und Handeingabe

### Das ändert sich für dich
- **Rückfragen zum AMS:** „Nein, sie steckt noch drin“ und „Nicht übernehmen“ gelten auch nach einem Neustart. Deine Wechsel von Hand ebenfalls.
- **Hotend wechseln (H2C):** Dein Eintrag bleibt, auch wenn der Drucker noch das alte Hotend meldet. Meldet er es länger, fragt die App. An einem echten Drucker noch nicht erprobt.
- **Pause, Fortsetzen, Abbrechen:** Grau, wenn der Befehl gerade nichts bewirken kann.
- **„Spule am Drucker“:** Das Fach steht in der Live-Ansicht, auch wenn es leer ist.
- **Ende nicht gesehen:** Der Druck zählt erst als gelungen, wenn du ihn bewertest. Bei Klipper holt die App Ergebnis und Verbrauch aus dem Verlauf von Moonraker, wenn Datei und Startzeit passen.

## 25.12.2026: Zurück in den Zulauf, Sets und Umlaute

### Das ändert sich für dich
- **Zurück in den Zulauf:** Beim erneuten Buchen bleiben alle Angaben erhalten, etwa Charge, Refill, Lagerort und der Drucker eines Ersatzteils. Benutztes und aufgebrauchtes Zubehör bleibt gebucht, und die App nennt vorher die Stückzahl. Verliehene Rollen bleiben ebenfalls.
- **Eingang stornieren:** Die Rückfrage zählt bedruckte, verbrauchte und verliehene Rollen und benutztes Zubehör auf.
- **Zusammengelegtes Zubehör:** Stornierst du einen der Käufe, bleiben nur die Stücke der anderen im Bestand.
- **Sets und Packungen:** Die Summe im Einkaufszettel rechnet Packungen mal Packungspreis. „Alles in den Wareneingang übernehmen“ legt alle Rollen eines Sets an. Die Stückzahl kommt aus dem Feld, nicht mehr aus dem Namen.
- **Umlaute:** Bestellvorschlag, Lieferzeit, Sortenangaben und Auswertung finden eine Sorte in jeder Schreibweise, auch mit Umlauten vom iPhone oder Mac.
- **Reichweite:** Proben zählen in der Auswertung nicht mehr als Verbrauch der Sorte.
- **Verleihen:** Liegt das Rückgabedatum in der Vergangenheit, sagt dir das Fenster, dass die Rolle damit überfällig ist.

## 25.12.2026: Gäste verlieren beim Ausfüllen nichts mehr, abgesagte Termine stehen da

### Das ändert sich für dich
- **Später weitermachen:** Im Wunsch bleibt alles stehen, was der Gast getippt, angehakt oder an Fotos gewählt hat, in jedem Schritt. Beim Ändern eines Wunsches gilt das auch, wenn er die Seite verlässt. **Abbrechen** verwirft die Änderung.
- **Fotos, die noch warten:** Der Gast sieht sie beim nächsten Wunsch oder bei der nächsten Nachricht wieder und kann sie mitschicken oder entfernen. **Neu anfangen** löscht sie sofort. Fotos, die du für ihn hochlädst, tauchen dort nicht auf und zählen nicht auf seine Grenze.
- **Nachricht an die Werkstatt:** Ein Text, den der Gast noch nicht gesendet hat, bleibt beim Zurückgehen und Neuladen stehen. Senden oder Abmelden löscht ihn.
- **Nachricht zu einem neuen Wunsch:** Der Wunsch bleibt „Neu“. Die Nachricht zählt als ungelesen, und du bekommst die Meldung. „Geändert“ heißt er erst, wenn der Gast Angaben, Fotos oder Dateien des Wunsches ändert.
- **Pforte neu aufbauen:** Der Hinweistext nennt alle Fälle, in denen die App das von selbst tut, und die Gründe stehen in Worten da.
- **Termin absagen:** Löschst du einen bestätigten Abholtermin, fragt die App nach, und der Gast liest, dass die Werkstatt den Termin abgesagt hat. Er kann einen neuen vorschlagen.
- **Rückfrage beantwortet:** Antwortet der Gast nur auf deine Frage, bleibt der Wunsch auf „Rückfrage“ und heißt nicht „Geändert“.
- **Gastkonten:** Ein abgelaufenes Konto heißt „abgelaufen am“. Nach einem Tipp auf **30 Tage verlängern** nehmen die Knöpfe kurz keinen zweiten an, und **Zugang zurücksetzen** steht dahinter.
- **Auskunft:** Fotos, die noch nirgends dranhängen, stehen nicht mehr als „Gehört zu: Wunsch“ darin.

## 25.12.2026: Installieren und Aktualisieren ohne Stolperstellen

### Das ändert sich für dich
- **Aus einem Klon oder dem ZIP der Quelltexte installiert:** Layerholm hat jetzt auch dort eine Fassung. Vor jeder neuen Fassung sichert die App den Stand vorher, und die Meldung zu neuen Versionen kommt an.
- **Home Assistant:** Die Anleitungen nennen die neuen Menüs „Apps“ (früher „Add-ons“) und die alten.
- **Anleitung zur Installation:** Sie sagt, wo du die Dateien herunterlädst, und dass der Proxmox-Container beim Booten starten soll.
- **Proxmox und Linux:** Keine seitenlangen Warnungen zur Sprache mehr. Der Einrichtungscode steht mit der Adresse ganz am Ende.
- **Entfernen:** Die Liste nennt nur noch Pakete, die wirklich auf dem Rechner sind.
- **Windows mit start-windows.cmd:** Wechselst du den Datenordner, zieht die Bibliothek mit, wenn sie darin lag. Ist der Port belegt, nennt die Meldung den passenden Befehl, und der Browser öffnet nicht das fremde Programm. Der Hinweis zu HTTPS nennt jetzt den richtigen Port.

## 25.12.2026: Offene Rechnungen, leere Filter und der Stand-Link

### Das ändert sich für dich
- **Kundenkarte:** Hast du eine Rechnung storniert und die Mahngebühr behalten, steht dort jetzt „storniert“ wie im Rechnungsbuch, nicht mehr „Erstattung offen“.
- **Kleinbetragsrechnung ohne Kunde:** Die App warnt nicht mehr dauerhaft und rät nicht mehr zum Storno. Du gibst die Rechnung als PDF weiter, eine E-Rechnung gibt es dafür nicht.
- **Rechnungsbuch:** Sind Rechnungen aus anderen Jahren noch offen, stehen Zahl und Betrag darüber, mit dem Knopf „Alle Jahre zeigen“.
- **Filter ohne Treffer:** Listen sagen jetzt, dass Suche oder Filter nichts finden, und bieten „Filter zurücksetzen“ an.
- **Stand-Link:** „Link löschen“ erscheint gleich nach dem Anlegen, jetzt auch in der Ansicht „Für Freunde“. Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr. Öffnest du es wieder, gilt er weiter.
- **Monatsbericht:** Die Texte nennen auch E-Mail als Weg.

## 25.12.2026: Handbuch zum Werkstatt-Tablet berichtigt

- Der Reiter mit den Fächern heißt wie bei deinem Drucker (AMS, CFS oder Fächer), nicht immer „Fächer“.

## 25.12.2026: Tafel und „Set aufteilen“ lesbar

### Das ändert sich für dich
- **Tafel:** Auftrags- und Kundennamen stehen ganz auf der Karte, auch in den schmalen Spalten am PC. Betrag und Termin bleiben in der Karte.
- **Set aufteilen am Handy:** Das Feld für den Namen hat eine eigene Zeile.

## 25.12.2026: Alle Verbindungen nach außen beschrieben

### Das ändert sich für dich
- **Wohin die App Daten schickt:** Handbuch, Einrichtung, Datenschutz-Vorlage und SECURITY.md nennen jetzt alle Ziele mit Anlass. Neu darin: Die Preisprüfung fragt Shops von selbst, sobald ein Eintrag einen Shop-Link hat (abschaltbar), und angetippte Links wie WhatsApp oder die Sendungsverfolgung öffnet dein Browser mit dem, was im Link steht.

## 25.12.2026: Diagnose, Update und Projektfenster halten still

### Das ändert sich für dich
- **Diagnose und Update:** Meldet der Drucker oder der Server ein Ergebnis, bleiben Knöpfe und Felder im Fenster stehen. Längere Meldungen zum Update liest du durch Schieben im Fenster.
- **Fertige Aufzeichnung:** „Neu aufzeichnen“ fragt nach, solange du die fertige Aufzeichnung nicht heruntergeladen hast. „Herunterladen“ startet keine neue Aufzeichnung mehr, wenn die Datei noch nicht geladen ist.
- **Gespeichertes Projekt:** Die Felder der Kalkulation rutschen beim Öffnen nicht mehr weg.

## 25.12.2026: Bedienung mit der Tastatur und klarere Texte

### Das ändert sich für dich
- **Tastatur:** Karten und Zeilen, die etwas öffnen, erreichst du jetzt mit der Tabulatortaste und drückst sie mit Enter oder der Leertaste.
- **Vorleseprogramme:** Suchfelder, Auswahllisten und Knöpfe, die nur ein Zeichen zeigen, haben jetzt einen Namen.
- **Am Handy:** Bei Häkchen mit langem Text läuft der Text neben dem Kästchen weiter. Die Gastseite passt in schmale Fenster.
- **Menüwege:** Hinweise und Hilfe nennen die Menüs so, wie sie heißen, etwa „Einstellungen › Drucker & Mehrfarb-Einheiten“.
- **E-Rechnung:** Fehlt etwas für die XRechnung, steht ZUGFeRD in einer eigenen Zeile.
- **Kleinigkeiten:** Zahl und Einheit bleiben in einer Zeile. Die Zeile „1 × = 0,00 €“ im Wareneingang erscheint erst mit einem Preis. Bei einem Projekt ohne Drucke fehlt jetzt der Hinweis auf private Drucke. Das Fenster „Fehler melden“ sieht aus wie die anderen.

## 25.12.2026: Neustart bei Druckern mit CFS, Start bei belegter Datenbank

- Endet die App zwischen der Verbrauchsmeldung eines Creality CFS und dem Buchen, holt der nächste Start die Buchung genau einmal nach, auch wenn der Druck inzwischen fertig ist.
- Greift beim Start gerade ein anderes Programm auf die Datenbank zu, etwa eine Sicherung, wartet die App bis zu 10 Sekunden. Vorher brach der Start sofort ab.

## 25.12.2026: Knöpfe bleiben stehen, wenn etwas nachlädt

### Das ändert sich für dich
- **Knöpfe an ihrem Platz:** Auf der Rollenkarte und im Lager wartet die App kurz auf Zusätze wie Foto, letzte Drucke oder Hinweise. Was später kommt, setzt sie unter die Knöpfe oder unter die Liste. In den Fenstern für neue Projekte, Rechnungen und QR-Codes rutschen die Felder nicht mehr weg, während etwas nachlädt.
- **Liste aktualisiert sich beim Tippen:** Hältst du einen Knopf gedrückt, während sich Warteschlange, Werkstatt-Tablet oder AMS-Seite von selbst neu aufbauen, kommt dein Tipp trotzdem an.
- **Reiter oben auf dem Handy:** Kommt der Zähler oben rechts erst mit den Daten, halten Seiten wie Farbpalette, Wartung oder AMS seine Zeile jetzt frei. Die Reiter darunter rutschen nicht mehr. Verlässt du eine Seite, bevor sie fertig geladen ist, bekommst du dazu keine Fehlermeldung mehr.
- **Hinweise in Fenstern:** Ein kurzer Hinweis wie „Gespeichert“ verschiebt in einem offenen Fenster nichts mehr, weder wenn er erscheint noch wenn er verschwindet. So triffst du nicht aus Versehen die Antwort daneben. Er steht unter dem Fenster oder, wenn dort kein Platz ist, über den unteren Knöpfen. Beim Wiegen mit der Waage bleiben die Knöpfe an ihrem Platz, wenn das Ergebnis kommt.

## 25.12.2026: Alarmsperre und Tasmota mit mehreren Relais

### Das ändert sich für dich
- **Einschalten während eines Alarms:** Die App fragt „Der Rauchmelder meldet Alarm. Trotzdem einschalten?“. Telegram und API-Schlüssel bekommen ein Nein.
- **Nachholen:** Die App schaltet jede Dose je Alarm nur einmal ab, auch über einen Neustart hinweg. Schaltest du sie wieder ein, bleibt sie an.
- **Melder fällt im Alarm aus:** Die App versucht offene Dosen weiter abzuschalten, höchstens 24 Stunden.
- **Melder kommt mit Alarm zurück:** War er länger als 10 Minuten weg, schaltet die App noch einmal alles aus und meldet es.
- **Tasmota mit mehreren Relais:** Jedes Relais steht einzeln zur Wahl. Bisher zugeordnete Geräte bleiben bei Relais 1. Die App fragt dort einmal nach und schickt je Gerät eine Meldung aufs Handy.

## 25.12.2026: Neustart mitten im Druck

### Das ändert sich für dich
- **Automatisches Buchen nach einem Neustart:** Ist die Druckdatei geholt und die App endet vor dem Buchen, bucht sie beim nächsten Start, genau einmal. Ist der Druck inzwischen fertig, folgt danach die Buchung des Endes.
- **„Ende nicht gesehen“:** Endet die App, bevor die Meldung gespeichert ist, kommt sie nach dem Start, höchstens einmal.
- **„Rolle korrigiert“:** Die Zeile steht nur noch einmal im Verlauf, auch wenn das Speichern zwischendurch scheitert.

## 25.12.2026: Düse wechseln

### Das ändert sich für dich
- **Düse wechseln:** Jede verbaute Düse hat jetzt den Knopf **Wechseln**, unter *Lager › Hotends* und bei *Einstellungen › Drucker*. Du wählst die neue aus dem Lager und sagst, wohin die alte kommt. Die neue bekommt Drucker und Platz der alten.
- **Rückgängig:** Direkt nach dem Wechsel holst du den Stand davor zurück.
- **Belegter Platz:** Trägst du eine zweite Düse auf denselben Platz ein, fragt die App, wohin die erste kommt. Sitzen schon zwei dort, steht das über der Hotend-Liste. Beim Düsenwechsler zählt jedes Fach für sich.
- **„Verbaut“ wählen:** Gibt es mehrere Plätze, fragt die App gleich nach Drucker und Platz.
- **Eigene Programme:** Auf einem belegten Platz antwortet die Schnittstelle mit 409. Mit `occupant_to` (`stock`, `defective`, `discarded`) sagst du, wohin die sitzende Düse kommt.

## 25.12.2026: Gäste, Namen mit Umlauten und Rückfragen beim Speichern

### Das ändert sich für dich
- **Weniger Rückfragen beim Speichern:** Die Frage „Das hat sich inzwischen anderswo geändert“ kommt nur noch, wenn wirklich jemand anderes den Wert geändert hat. Den Wunschtermin eines Gastes übernimmst du als Liefertermin ohne Rückfrage.
- **Namen mit Umlauten:** „Jörg“ und „JÖRG“ gelten jetzt als derselbe Name, bei Gästen, Benutzern, Lagerorten, Sorten und auf der Einkaufsliste. Vorhandene Doppelte bleiben, wie sie sind, und du meldest dich wie gewohnt an.
- **Materialberatung:** „Speichern“ sendet nur noch, wenn du etwas geändert hast, und ein Doppeltipp speichert einmal.
- **Gastseite:** Ist das Nachrichtenfeld gesperrt, steht dort, dass der Gast morgen wieder schreiben kann. Nach „Abgeholt“ verschwindet der Abholhinweis.
- **Gäste-Seite:** Wartet die App auf die Pforte, bleiben offene Rückfragen und halb getippte Eingaben stehen. Der Verbindungsstand ändert sich trotzdem.
- **Neue Links:** Der Link zum Zurücksetzen und der neue Einladungslink erscheinen direkt beim Gast.
- **Nur ansehen:** Die Erklärung zu Knöpfen, die du nicht siehst, ist weg.
- **Rote Zahl bei den Wünschen:** Sie erscheint auch, wenn die Pforte noch nie verbunden war.

## 25.12.2026: Benachrichtigungen, Steckdosen und Home Assistant

### Das ändert sich für dich
- **Benachrichtigungen aus:** Ist die Funktion ausgeschaltet, schickt die App nichts an ntfy oder Telegram, und der Bot fragt nicht mehr nach Nachrichten.
- **Steckdosen aus:** Sind alle Funktionen ausgeschaltet, die Steckdosen nutzen, fragt die App keine Dose mehr ab und schaltet keine nach Leerlauf aus.
- **Home Assistant über MQTT:** Speicherst du die Einstellung erneut, während der Broker noch antwortet, bleibt nur eine Verbindung offen.

## 25.12.2026: Verleihen aus dem Fach, Umlegen zurücknehmen, Daten in der Zukunft

### Das ändert sich für dich
- **Verleihen, während die Rolle im Fach steckt:** Die App fragt, ob du sie herausgenommen hast. Sagst du Ja, leert sie das Fach und trägt die Rolle als verliehen ein. Bei Nein bleibt alles, wie es war.
- **Drucker meldet die verliehene Rolle weiter:** War das Fach dazwischen nie leer oder anders belegt, bleibt der Eintrag, und die App sagt dir das einmal. Sonst beendet der Chip im Fach das Verleihen.
- **Waage:** Liest sie den Chip oder das Etikett einer verliehenen Rolle, gilt die Rolle als zurück.
- **Umlegen:** „Rückgängig“ bringt beide Rollen an ihren alten Platz.
- **Import aus einer Datei:** Liegt ein Kauf-, Anbruch-, Aufbrauch- oder Trockendatum in der Zukunft, ist es so ungültig wie ein unlesbares. Kosten und Drucke überspringt die App mit Zeile, Wert und Grund, bei Rollen und Druckern bleibt das Feld leer.

## 25.12.2026: Rauchmelder bleibt dran, Rollenlisten mit Platz und Rest

### Das ändert sich für dich
- **Steckdose antwortet beim Alarm nicht:** Die App versucht es weiter, solange der Alarm läuft, und meldet es, sobald die Dose aus ist.
- **Zweiter Melder:** Schlägt während eines Alarms ein weiterer Melder an, schaltet die App noch einmal alles aus und meldet es.
- **Neue Zuordnung im Alarm:** Ordnest du eine Steckdose während des Alarms einem Drucker zu, schaltet die App sie mit aus.
- **Verstellte Uhr:** Die Meldung über einen ausgefallenen Melder kommt auch dann, wenn du die Uhr zurückstellst.
- **Rolle wählen:** Auf der AMS-Seite, bei Deckeln und NFC-Chips stehen Drucker, Fach und Rest wie in den Druckformularen.

## 25.12.2026: Mehrere Drucker, Warteschlange und Rollenauswahl

### Das ändert sich für dich
- **Kosten bei mehreren Druckern:** Vorschau und gespeicherter Druck rechnen mit demselben Drucker.
- **Von Hand eintragen:** Hast du mehrere Drucker, wählst du den Drucker. Vorbelegt ist der zuletzt benutzte. Im Verlauf kannst du ihn nachträglich ändern.
- **Kosten pro Stunde:** Übersicht und Einstellungen nennen Abschreibung und Strom für jeden Drucker.
- **Schätzung im Angebot:** Kosten deine Drucker verschieden viel pro Stunde, steht dabei, mit welchem Drucker die App gerechnet hat.
- **Drucker aus:** Die Warteschlange rechnet mit den Rollen, die du eingetragen hast. Passt keine, steht dort „Stand unbekannt“ und nicht mehr „fehlt“.
- **Pause und Fehler:** Die Warteschlange zeigt bei einem pausierten Drucker „pausiert“, bei einem Fehler „Drucker meldet einen Fehler“. Einen pausierten Drucker plant sie nur ein, wenn kein anderer den Druck übernehmen kann.
- **Rollenauswahl:** Jede Rolle steht mit Drucker, Fach und Restgewicht in der Liste.
- **Verlauf:** Laufende Drucke stehen unter einer eigenen Überschrift und zählen nicht mehr bei „Zu bewerten“ mit.
- **Snapmaker U1:** Die App legt kein Fach „Spule am Drucker“ mehr an. Vorhandene Fächer bleiben.
- **Zwei Geräte bei den Steckdosen:** Speichern zwei Geräte gleichzeitig, während die App eine Leiste abfragt, bleibt die Zuordnung des anderen erhalten.
- **Rauchmelder:** Schaltest du den Melder während eines Alarms aus und wieder ein, schaltet ein noch anhaltender Alarm die Steckdosen erneut ab.
- **Zeitraffer:** Endet ein Druck, während der Zeitraffer ausgeschaltet ist, hängt die App den nächsten Druck nicht mehr an diese Aufnahme an.

## 25.12.2026: Bezahlt und offen beim Verkaufen

### Das ändert sich für dich
- **Nach einem Storno:** Hakst du das Projekt wieder als bezahlt ab, zählt das Geld in Jahresliste und Kundenkarte. Was noch auf der stornierten Rechnung liegt, zählt die App nur einmal. Stellst du dafür eine neue Rechnung, bucht sie dieses Geld um.
- **Schon bezahlt und dann Rechnung:** Die Zahlung bekommt den Tag, an dem du das Projekt als bezahlt abgehakt hast. Die Einnahme bleibt in ihrem Jahr. Auf der Rechnung steht „Betrag erhalten am …“, auch in der E-Rechnung. Ältere Rechnungen bleiben, wie sie sind.
- **Storno nach Zahlung:** Kam auf die stornierte Rechnung schon Geld, steht das Projekt nicht mehr als offen. Was noch zurückgeht, zeigt die App als „Erstattung offen“. Ohne Zahlung bleibt der Preis offen.
- **Zahlung zurücknehmen:** Steht auf der Rechnung „Betrag erhalten“, fragt die App vorher nach.
- **Tafel:** Gibt es eine Rechnung, steht als offen, was auf ihr noch fehlt.
- **Jahresliste:** Bezahlte Aufträge ohne Rechnung rechnen mit dem Steuersatz des Kunden, wenn die Kalkulation keinen nennt.
- **Monatsbericht:** Zahlungseingänge enthalten auch bezahlte Aufträge ohne Rechnung.
- **Testmodus:** Die Kundenkarte zählt ein Projekt mit Testrechnung einmal.
- **Kommazahlen:** Marge, Steuersatz und Mahnpauschale zeigen ihre Nachkommastellen.

## 25.12.2026: Ausgeschaltete Funktionen, Bestellmails und Eingaben

### Das ändert sich für dich
- **Ausgeschaltete Funktionen:** Telegram-Bot, KI-Werkzeuge (MCP), Home Assistant, Prometheus und Meldungen halten sich jetzt an deine Schalter. Der Bot sagt, was ausgeschaltet ist, und /hilfe nennt nur Befehle, die gehen. Home Assistant entfernt die Sensoren ausgeschalteter Funktionen.
- **Bestellmails:** Betreffzeilen mit Umlauten liest die App richtig. Eine beschädigte Mail-Datei meldet sie in einem deutschen Satz.
- **Lagersuche im Bot:** `/bestand` und die Suche gehen nach Material, Farbe und Hersteller, nicht mehr nach dem Lagerort. Nennst du genau einen Lagerort, zeigt der Bot, was dort liegt.
- **Eingaben:** Die App lehnt Uhrzeiten ab, die es nicht gibt, den MQTT-Port 0, eine neue Adresse der App ohne http:// oder https:// und Webhooks, die nur unbekannte Ereignisse nennen. Gespeicherte Werte bleiben.



## 25.12.2026: Verliehene Rollen, Kleinteile und Datumsangaben

### Das ändert sich für dich
- **Verliehene Rolle ins Fach:** Die App fragt „Ist sie zurück?“. Sagst du Ja, legt sie die Rolle ein und beendet das Verleihen. Bei Nein bleibt alles, wie es war. Liest der Drucker den Chip der Rolle oder ordnest du einen erkannten Chip zu, beendet die App das Verleihen ohne Frage.
- **Eingeschweißte Rolle ins Fach:** Sie gilt danach als ausgepackt. Mit „Rückgängig“ direkt nach dem Einlegen verschweißt die App sie wieder.
- **„Rolle gewechselt?“:** Mit „Abbrechen“, dem Kreuz oder Escape brichst du den Wechsel ab. Die App speichert dann nichts.
- **Kleinteile vom Einkaufszettel:** Buchst du den Einkauf, zählt die App die Stückzahl zum Bestand des Kleinteils. Nimmst du den Einkauf zurück, zieht sie die Menge wieder ab. Alte Einträge stellt sie beim Start um.
- **Zuletzt bezahlt:** Beim Zubehör steht der Preis je Stück und nur aus einem Einkauf mit genau diesem Namen.
- **Unter Mindestbestand:** „+ Einkaufszettel“ rechnet ab, was schon auf dem Zettel steht oder unterwegs ist.
- **Datum in der Zukunft:** Kaufdatum, Anbruch, Aufbrauchen und Trocknen lehnt die App ab, wenn der Tag erst noch kommt. Vorhandene Einträge kannst du weiter speichern.
- **Lagerorte:** Namen wie „AMS 1 · Fach 2“ nimmt die App nicht mehr an, weil sie diese selbst für Fächer vergibt.
- **Abgebrochener Druck:** Kennt die App den Stand beim Abbruch nicht, bleibt das Gramm-Feld leer.
- **Auftragstafel:** Unter der Tafel steht wieder, wie du Karten verschiebst und öffnest.
- **Rote Meldung im Fenster:** Sie verschwindet, sobald du weitertippst.

## 25.12.2026: Eigene Dateien einlesen und Sicherungsziel

### Das ändert sich für dich
- **Eigene Exporte:** Liest du *Lager*, *Kosten* oder *Drucke* wieder ein, erkennt die App die Einträge als Dubletten, auch bei krummen Druckzeiten und bei Kostenzeilen aus dem Lager.
- **Alles als ZIP:** Die Tabellen daraus und einige Listen der App (zum Beispiel *Einnahmen & Ausgaben*) lehnt der Import jetzt ab und nennt den passenden Weg.
- **Spoolman-Datei:** Preis und Gewicht der Rolle gehen vor denen des Filaments, das Restgewicht rechnet die App aus dem Verbrauch. Die JSON-Datei aus Spoolman liest sie jetzt auch. Geprüft mit nachgebauten Dateien.
- **Import zurücknehmen:** Angelegte Projekte und Lagerorte verschwinden mit. Hängt noch etwas daran, bleiben sie und die App nennt sie.
- **Kopie aufs NAS oder in einen Ordner:** Den eigenen Sicherungsordner nimmt die App nicht mehr als Ziel, auch nicht für die Komplettsicherung und das Belegarchiv.
- **Deutsche Schreibweise:** Die Import-Vorschau zeigt Daten als TT.MM.JJJJ, der Papierkorb Preise mit Komma.
- **Excel-Dateien:** Zellen mit Uhrzeit (zum Beispiel die Druckdauer 3:30) liest die App als Zeit und Umlaute oder Sonderzeichen in XML-Schreibweise als Zeichen.
- **Aufräumen:** Dateien, an denen noch ein Eintrag im Papierkorb hängt, sind gekennzeichnet; vor dem Löschen fragt die App nach.

## 25.12.2026: Neustart am Ende eines Drucks

### Das ändert sich für dich
- **Neustart genau am Ende eines Drucks:** Beim nächsten Start holt die App Buchung, Abzug in der Warteschlange und Meldung nach, jeweils einmal. Die Meldung sagt, dass sie nachgeholt ist, und hat kein Kamerabild.
- **Nur neue Fälle:** Drucke, die vor diesem Update offen geblieben sind, bucht die App nicht nachträglich.

## 25.12.2026: Zugriff von außen, Adressen und Anleitungen

### Das ändert sich für dich
- **Zugriff von außen:** Alle Anleitungen und Hinweise sagen jetzt dasselbe. Unter Docker und im Home-Assistant-Add-on kommst du von unterwegs nur per VPN an die App.
- **Adressen:** Fehlt `http://` oder `https://`, sagt die App genau das.
- **Windows ohne Installation:** `start-windows.cmd` verlangt Node.js 24 oder neuer und nennt dir die gefundene ältere Version.
- **Add-on:** Die Anleitung beschreibt die erste Installation aus dem Paket.
- **Gast-Pforte im Add-on:** Der Hinweis nennt die Option `guest_proxy`.

## 25.12.2026: Steckdosenfrage und Ersatzrolle

### Das ändert sich für dich
- **Frage zur Steckdose:** Ist die Zuordnung wieder offen, fragt die App erneut, auch kurz nach deiner Antwort, nach einem Neustart oder nach dem Zurückspielen. Vorher blieb die Meldung dann manchmal aus.
- **Druck nach dem Ende erfassen:** Hat eine Ersatzrolle übernommen, speichert die App den Druck und die Aufteilung auf beide Rollen in einem Schritt. Stürzt die App dabei ab, fehlt die Aufteilung nicht mehr.
- **Ende eines Drucks:** Anteil beim Abbruch, Strom, Ersatzrolle und „Bitte bewerten“ speichert die App zusammen. Stürzt sie dabei ab, bleibt keine halbe Buchung zurück.
- **Wunsch annehmen:** Projekt oder Eintrag in der Warteschlange und den Stand des Wunsches speichert die App zusammen. Nach einem Absturz legt ein zweiter Klick nichts doppelt an.

## 25.12.2026: Gäste unter Docker, Rückweg und Einrichtung

### Das ändert sich für dich
- **Gäste unter Docker und im Add-on:** Die Seite *Gäste* sagt jetzt, wenn gerade kein Gast hereinkommt, und warnt vor dem Einladen. Unter Docker brauchst du HTTPS und *Zugang von außen*. Im Home-Assistant-Add-on trägst du dafür bei der neuen Option `guest_proxy` die Adresse deines HTTPS-Proxys ein.
- **Meldungen für Gäste:** Unter Docker steht beim Anmelden nicht mehr „nur im Heimnetz“, wenn der Gast womöglich zu Hause ist.
- **Zurück zur vorigen Fassung unter Docker:** Die Anleitung führt mit vollständigen Befehlen durch den Normalfall. Eine Zahl musst du nicht mehr nachschlagen.
- **Einrichtung:** Lädst du die Seite neu, macht der Assistent am selben Schritt weiter.
- **Einrichtungscode:** Die erste Seite nennt auch den Start mit `start-windows.cmd`.
- **Abgebrochene Dateien:** Bricht das Holen einer Druckdatei oder das Schreiben einer Sicherung ab, bleibt kein halb geschriebener Rest liegen.

## 25.12.2026: Steuersatz, Mahnbeträge und Datumsangaben

### Das ändert sich für dich
- **Kleinunternehmer:** Mit dem Haken „Kleinunternehmer“ rechnet die App überall mit 0 %, auch wenn in Projekt, Kunde oder Einstellungen noch ein Satz gespeichert ist. Die Felder für den Steuersatz blendet sie aus. Schaltest du den Haken aus, gilt der gespeicherte Satz wieder. Alte Belege behalten ihren Satz.
- **Mahnungen:** Fenster, Liste, Mail und PDF nennen denselben Betrag, mit den Gebühren früherer Mahnungen. Der Mailtext sagt ihn gleich mit. Wenn eine Testrechnung noch nicht fällig ist, steht dort „fällig am“.
- **Rechnung und Mahngebühr in einer Zahlung:** Ist eine Gebühr offen, schlägt das Zahlungsfeld beide Beträge als eine Summe vor und nennt die Teile.
- **Jahresliste:** Stehen darin bezahlte Aufträge ohne Rechnung, weisen die Seite mit dem Download und die CSV-Datei darauf hin, dass dafür der heutige Steuersatz gilt.
- **Rechnungen aus älteren Versionen:** Steht in der Rechnung ein Steuersatz, zeigt die App diesen und rechnet nicht mit dem heutigen.
- **Rechnungsbuch:** Unter „bezahlt“ siehst du, wie viel davon Mahngebühren sind.
- **Datum weit weg:** Liegt ein Zahlungsdatum mehr als 90 Tage vor der Rechnung oder ein Leistungsdatum mehr als ein Jahr davor oder danach, fragt die App einmal nach.
- **Zu viel gezahlt:** Die Meldung sagt, was du tun kannst.
- **Datum auf Deutsch:** CSV-Dateien, das Belegarchiv, E-Rechnungen und Meldungen schreiben Daten als 25.12.2026. Die Auftragsliste im Archiv nennt die Spalten der Tafel.
- **Falsches Datum:** Gibt es den Tag nicht (etwa den 30.02.), sagt die App nur das.
- **Rechnung ohne Preis:** Das Fenster zeigt nur den Weg zum Preis.
- **Textbausteine:** Der Platzhalter {betrag} setzt wieder den Betrag ein.
- **PDF mit mehreren Positionen:** Die Trennlinien der Tabelle laufen nicht mehr durch den Text.

## 25.12.2026: Abbruch, Rauchmelder und Rollenwechsel

### Das ändert sich für dich
- **Abgebrochener Druck:** Die App bucht nach dem höchsten Fortschritt, den sie bei diesem Druck gesehen hat, auch wenn der Drucker danach 0 % meldet. Weiß sie ihn nicht, bleibt die Menge vom Start stehen und die App bittet dich, den echten Verbrauch einzutragen.
- **Verbindung weg, Drucker kommt leer zurück:** Die App behauptet dann weder „abgebrochen“ noch „fertig“. Die Buchung vom Start bleibt, und du liest in Notiz und Meldung, dass die Verbindung weg war und du bitte nachsiehst. Nennt der Drucker selbst das Ergebnis, etwa im Verlauf von Klipper, übernimmt die App es.
- **Ende nicht gesehen und Ersatzrolle:** Die App zeigt den Auftrag erst als beendet, wenn die Menge schon auf die Rollen verteilt ist.
- **Rolle in einem anderen Drucker:** Die App bucht und empfiehlt sie nicht mehr von selbst. Leere Rollen stehen in der Auswahl hinten.
- **Rolle im Fach getauscht:** Druckt der Drucker gerade aus einem anderen Fach und hat dieses Fach schon gedruckt, fragt die App, ob die Rolle von Anfang an drin war oder gerade gewechselt wurde.
- **Rauchmelder ausgefallen:** Antwortet ein Melder 10 Minuten lang nicht, bekommst du eine Meldung, und eine zweite, wenn er wieder da ist. Die App schaltet dabei nichts ab. Bei einem Alarm kommt jetzt eine Meldung statt zwei.
- **Meldung „Druck pausiert“:** Fortschritt und Schicht stammen vom Zeitpunkt der Pause. Läuft der Druck schon weiter und nennt der Drucker keinen Fehlercode, kommt keine Meldung mehr nach.
- **Ein Halter ohne AMS:** Reicht die Rolle nicht, rät der Start-Hinweis, eine Ersatzrolle bereitzulegen.
- **Waage:** Bucht sie nicht, steht im Protokoll der Grund.
- **Strom & Steckdosen:** Die Steckdose des Trockners heißt „Filamenttrockner“. Bei einer alten Shelly (vor Gen2) sagt die App, dass sie über Home Assistant geht.

Geprüft mit nachgestellten Druckern, Steckdosen und Home Assistant, noch nicht an echten Geräten.

## 25.12.2026: Gastwünsche, Auskunft und Datenschutz verständlich

### Das ändert sich für dich
- **Rote Zahl bei den Druckwünschen:** Sie zählt auch einen Terminvorschlag, einen zurückgezogenen Wunsch, eine Änderung, die zu spät kam, und eine ungelesene Nachricht, auch bei erledigten Wünschen. Die zugeklappte Karte nennt den Grund. Einen Terminvorschlag zählt sie für den Admin, denn nur er bestätigt ihn. Die Rolle Werkstatt liest am Wunsch, dass ein Admin das übernimmt.
- **Gast zieht zurück:** Warteschlange, Projekt und Tafel sagen „Gast hat zurückgezogen“. Die App löscht dort nichts von selbst.
- **Auf einen Blick:** Die Kachel Druckwünsche nennt, was neu für dich ist und was du noch nicht angenommen hast.
- **Speichern ohne Änderung:** Speichert ein Gast seinen Wunsch unverändert, erfährst du davon nichts.
- **Auskunft für Gäste:** Jeder Eintrag trägt die passende Beschriftung. Ein benutzter oder abgelaufener Einladungslink gilt nicht mehr als nutzbar.
- **Datenschutztexte:** Sie nennen jetzt Dateien, Fotos und die Dienste für Meldungen (Telegram, ntfy, E-Mail, Webhooks) und erklären einfacher, wo die Gast-Seite erreichbar ist und was beim Löschen passiert.
- **Angefangener Wunsch:** Der Browser des Gasts merkt sich den Text bis zu 30 Tage, auch wenn er das Fenster schließt. Abmelden und Absenden löschen ihn.
- **Benutzter Einladungslink:** Die Seite fragt, ob das Konto schon angelegt ist, und führt zur Anmeldung.
- **Fehlermeldungen:** Sie verschwinden, sobald der Gast etwas an der Eingabe ändert. Links dürfen mit http:// oder https:// beginnen, und die Texte sagen das.
- **Materialvorschlag:** Schlägt die App PETG vor, steht dort jetzt richtig: Es hält mehr Wärme aus als PLA und weniger als ASA.
- **Rollen Werkstatt und Nur ansehen:** Die Wunschseite zeigt nur Verweise und Felder, die deine Rolle nutzen darf. „Nur ansehen“ sieht bei den Druckwünschen keine Zahl, die etwas von dir verlangt.

## 25.12.2026: Deine Angaben bleiben, wenn du nur eine änderst

### Das ändert sich für dich
- **Druck nachbearbeiten:** Änderst du nur den Grund oder nur die Anzahl der Teile, speichert die App das jetzt. Änderst du nur das Ergebnis von „Teilweise gut“ auf „Fehldruck“, bleibt dein Grund stehen.
- **Abgebrochener Druck mit verbrauchter Rolle:** Bei Gramm und Kosten des Drucks rechnet die App jetzt nur den gedruckten Anteil.
- **Zurück in den Zulauf:** Hat ein anderes Gerät inzwischen einen Teil der Bestellung gebucht, liegt danach nichts doppelt in der Liste, und die App meldet nicht mehr „Nicht gefunden“.
- **Weniger Rückfragen im Zulauf:** Hast du nur selbst abgehakt, fragt die App nicht mehr, ob sich anderswo etwas geändert hat.
- **Druckplatte umziehen:** Legst du eine Standardplatte zu einem anderen Drucker, hat er danach nur diese eine als Standard.
- **Modellbibliothek:** „Speichern“ entfernt „Neu“ auch dann, wenn du nichts geändert hast.
- **Material nach dem letzten Haken:** Lässt sich das Fenster nicht laden, kommt „Rückgängig“ sofort.
- **Verbrauchte Rolle mit Rest:** Trägst du bei ihr nur ein Restgewicht ein, gilt sie wieder als angebrochen, wie nach „Zurückholen“.
- **Angaben, die sich widersprechen:** „Verbraucht“ mit Restgewicht und „eingeschweißt“ bei einer angebrochenen Rolle speichert die App nicht. Sie sagt dir, was du ändern kannst.
- **Virenscanner:** Nach einem Update der Signaturen zeigt die App den neuen Stand, auch kurz nach dem Start.
- **Andere Programme an der Schnittstelle:** Schickt ein Programm nur eine einzelne Angabe, bleiben die übrigen gespeichert.

## 25.12.2026: Meldungen über Fenstern, Rückgängig beim Verbrauchen, Dezimalkomma

### Das ändert sich für dich
- **„Rückgängig“ bei offenem Fenster:** Geht zusammen mit der Meldung ein Fenster auf, bedienst du den Knopf im Fenster selbst, auch mit der Tastatur. Die Meldung wartet, bis du das Fenster schließt.
- **„Neues Abzeichen“:** Die Meldung wartet, bis kein Fenster und keine andere Meldung offen ist. Vorher konnte sie den Knopf „Rückgängig“ ersetzen.
- **Rolle versehentlich verbraucht:** „Rückgängig“ gibt es jetzt auch nach dem Restgewicht, nach der Waage, nach dem Speichern eines Drucks, bei der Inventur, beim Herausnehmen und Wechseln im AMS und im Fenster „Bearbeiten“. Eine Rolle aus einem Fach kommt dorthin zurück.
- **Angebrochene Rolle ohne Restgewicht:** Verbrauchst du sie, zählt die App ihr Nenngewicht abzüglich der schon gebuchten Drucke als verbraucht. Ältere Buchungen bleiben, wie sie sind.
- **Komma in Zahlen:** Die App trennt Namen und Auswahlfelder nicht mehr an einem Dezimalkomma wie in „0,4 mm“ oder „1,5 kg“.
- **Rollen ohne Farbcode:** Beim Suchen nach einer Farbe nimmt die App die Farbe aus dem Namen der Rolle. Kennt sie den Namen nicht, sagt sie dir, welcher Rolle der Farbcode fehlt. Von selbst bucht sie wie bisher.
- **Druckliste als CSV:** Die neue Spalte „Kleinteile €“ steht vor „Aufschlag €“, und die Spalten ergeben zusammen „Gesamt €“.
- **Zahlen und Abstände:** „1 erfasster Druck“ statt „1 erfasste Druck“. In der Warteschlange und in anderen Zeilen mit Knöpfen kleben die Teile nicht mehr aneinander.
- **Wert des Lagers:** Die Übersicht sagt, dass angebrochene Rollen mit vollem Kaufpreis zählen. Vor dem Stornieren eines Wareneingangs nennt die App die angebrochenen Rollen.

## 25.12.2026: Fotos und Clips beim Zurückspielen, CSV zurücklesen, Sicherung vor dem Update

### Das ändert sich für dich
- **Zurückspielen:** Die Rückfrage und das Hinweisfenster nennen, wo deine Fotos und Clips liegen: in der Komplettsicherung oder im Medienpaket, mit Datum. Gibt es keine Sicherung davon, sagen sie auch das.
- **Übersicht der Sicherungen:** Ein leeres oder altes Medienpaket steht dort nicht mehr als „ok“.
- **Komplettsicherung:** Zwei Läufe in derselben Minute enden nicht mehr mit einem Fehler. Der zweite bekommt „-2“ im Dateinamen.
- **Lager aus CSV:** Angebrochen, Verbraucht, Getrocknet und Listenpreis kommen beim Einlesen mit.
- **Drucke aus CSV:** Die Kostenspalten, die Druckplatte und die einzelnen Filamente mit ihren Gramm kommen mit. Die Vorschau nennt, was die App nicht übernimmt.
- **CSV-Vorlagen:** Die Vorlagen für Lager und Drucke haben dafür neue Spalten. Du darfst sie leer lassen.
- **Update:** Jede Anleitung sagt jetzt, dass du zuerst sicherst.
- **Kleine Sicherungen:** Die Liste zeigt sie in KB statt als „0 MB“.

## 25.12.2026: Hefte mit der App abgeglichen

- **Handbuch Kapitel 1 bis 9:** Menüwege, Knopfnamen und Vorgaben passen wieder zur App, zum Beispiel bei der Leiste unten, der Rollenkarte und dem Werkstatt-Tablet.
- **Handbuch Kapitel 10 bis 18:** Text und Bilder passen wieder zur App.
- **Verliehene Rollen:** Die App schlägt sie nicht mehr zum Drucken vor und zählt sie nicht als Ersatz. Zum Bestand und zum Mindestbestand zählen sie weiter, denn sie gehören dir.
- **Handbuch ab Kapitel 19 und Hilfe in der App:** Namen, Wege und Vorgaben sind berichtigt. Verbrauchte Rollen findest du unter dem Filter „Verbraucht“. Zur XRechnung steht da, welcher Stand geprüft wurde.
- **Leiste unten anpassen:** Der Punkt steht jetzt direkt unter *Einstellungen › Darstellung*. Er gilt für dein Konto auf allen Geräten.
- **Preisprüfung mit KI:** Der Schalter heißt nicht mehr „Lokale KI“, denn er nutzt die KI, die du eingerichtet hast.
- **Einrichtung, Vorstellung und Schnellstart:** Menüwege und Bildunterschriften sind berichtigt. Das Bild der Druckerkarte zeigt jetzt IP-Adresse, Seriennummer und Zugangscode. Die Einrichtung sagt, was Gäste unter Docker und im Home-Assistant-Add-on brauchen.
- **Kalibrierwerte:** Der Hinweis auf der Seite nennt den richtigen Knopf.

## 25.12.2026: Installationsanleitung mit einfachen Schritten

### Das ändert sich für dich
- **Update und Rückweg:** Die Installationsanleitung nennt jetzt zuerst die wenigen Schritte, die du brauchst. Die Einzelheiten stehen darunter.
- **Gast-Pforte und Umzug:** Für jede Installationsart steht ein Befehl oder ein Klickweg da. Auch beim Umziehen auf einen neuen Rechner.
- **Kürzer und verständlicher:** Die Kapitel zu Home Assistant, Spoolman, Modellen und Druckersuche kommen ohne Programmierbegriffe aus.
- **Handbuch:** Ergänzt sind zwei Sätze zur Inventur und zu den Rechten der Rolle Werkstatt.

## 25.12.2026: Kleine Fehler auf Übersicht, Reparaturen und beim Zurückspielen

### Das ändert sich für dich
- **Auf einen Blick, Kachel Lager:** Der Wert deines Lagers ragt nicht mehr in die Kachel daneben.
- **Auf einen Blick, Druckwünsche:** Die Kachel schreibt jetzt „noch nicht angenommen“. Vorher stand dort „offen“, und die Zahl passte nicht zur Wunschliste, die auch angenommene Wünsche als offen zählt.
- **Reparaturen:** Die Trennlinie steht zwischen zwei Vorgängen und läuft nicht mehr durch die Ticket-Zeile.
- **Nachtsicherung aus der Liste zurückspielen:** Die App sagt danach, was nicht in der Sicherung war, zum Beispiel Fotos und Clips.
- **Assistent, Schritt 3:** Der Hinweis „nur auf diesem PC“ steht in normaler Schrift.

## 24.12.2026: Zuordnung im Fach korrigieren, Verbrauchsprotokoll

### Das ändert sich für dich
- **Falsche Rolle im Fach eingetragen:** Du änderst während des Drucks die Rolle in dem AMS- oder CFS-Fach, aus dem gerade gedruckt wird, und der Drucker hat nicht pausiert? Dann zählt der ganze Druck für die neue Rolle, und der Verlauf nennt die Korrektur.
- **Rolle wirklich getauscht:** Nach einer Pause oder „Filament ausgegangen“ teilt die App ab dem Stand der Pause, auch wenn du die neue Rolle erst später einträgst. Am externen Halter zählt jeder Wechsel als Tausch. War die App während des Drucks aus oder ohne Verbindung, teilt sie ebenfalls.
- **Ende nicht gesehen, Druck läuft weiter:** Wechselt der Drucker danach noch einmal, stimmt die Aufteilung jetzt.
- **Zwei Positionen auf einer Rolle:** Änderst oder entfernst du eine, bleibt die Verbrauchszeile der anderen im Protokoll.
- **Creality K2 mit CFS:** Bei mehreren gleichen Rollen meldet die App nicht mehr „Rolle geraten“, weil die Farbe des Drucks das Fach festlegt.

Geprüft mit nachgestellten Druckern (Bambu und Creality CFS), noch nicht an echten Geräten.

## 24.12.2026: Doppeltippen auf weiteren Knöpfen und in der Gast-Pforte

### Das ändert sich für dich
- **Weitere Knöpfe:** Auch Senden, Speichern, Löschen, Zurückholen und das Steuern des Druckers bleiben gesperrt, bis die App fertig ist. Das gilt auch für Formulare und Fenster. Der Notfall-Knopf bleibt immer frei.
- **Gast-Pforte:** Schickt ein Gast dieselbe Nachricht innerhalb von 10 Sekunden noch einmal, steht sie nur einmal da.
- **Meldung „Druck pausiert“:** Beginnt gleich danach der nächste Druck, steht sie trotzdem beim richtigen.
- **Anmelden über dem Fenster:** Die Esc-Taste löscht nicht mehr, was du dort schon getippt hast.
- **Liegengebliebene Zeitraffer-Bilder:** Beginnt der nächste Druck, während die App aus ist, nennt sie dir beim Zeitraffer den Druck, die Zahl der Bilder und den Ordner.

## 24.12.2026: Bearbeiten bei zwei Geräten, Anmelden über dem Fenster

### Das ändert sich für dich
- **Bearbeiten:** Die App speichert nur, was du im Fenster oder Formular geändert hast. Bucht währenddessen jemand anderes, bleibt diese Buchung stehen. Habt ihr beide dasselbe Feld geändert, zeigt dir die App beide Werte und fragt.
- **Gelöschter Eintrag:** Speicherst du einen Eintrag, den jemand inzwischen gelöscht hat, sagt die App das. Deine Eingaben bleiben im Fenster.
- **Abgemeldet beim Tippen:** Die Anmeldung erscheint über dem offenen Fenster. Nach dem Anmelden mit demselben Konto speicherst du dort weiter. Bei einem anderen Konto schließt die App das Fenster.
- **„Rückgängig“:** Kommt eine zweite Meldung, steht sie darüber, und „Rückgängig“ bleibt antippbar.
- **Keine Verbindung:** Statt „Failed to fetch“ sagt die App auf Deutsch, dass sie den Server nicht erreicht.
- **Zubehör und Kleinteile:** Hast du in der Karte etwas eingetragen und tippst dann auf „Zeile korrigieren“, „Bezeichnung“, „Stück je Packung“, „Zusammenlegen“ oder „Aufteilen“, fragt die App vorher.
- **Neuladen und Schließen:** Steht in einem Fenster eine ungespeicherte Eingabe, fragt der Browser vorher nach.
- **Auch in den Einstellungen:** Backup-Plan, Offsite, Belegarchiv, Home Assistant, Mailserver, KI, Strom und Steckdosen, Rauchmelder, Gast-Pforte, Benutzerkonten und die übrigen Formulare schreiben nicht mehr über das, was inzwischen an einem anderen Gerät geändert wurde. Dasselbe gilt für Zulauf, Materiallisten, Kaufbelege, Druckprofile und Kalibrierungen. Passwörter nennt die Rückfrage nie.
- **Hochladen:** Bricht die Verbindung beim Hochladen ab, meldet die App das auf Deutsch.

## 24.12.2026: Die App bucht auf die richtige Rolle

### Das ändert sich für dich
- **Gleiche Rollen in mehreren Fächern:** Die App bucht auf das Fach, aus dem der Drucker druckt. Meldet er das Fach erst während des Drucks, bucht sie spätestens am Ende um. Meldet er es nie, steht beim Druck „Rolle geraten“, und du kannst die Rolle ändern. Eine Rolle, die du selbst gewählt hast, bleibt.
- **Zwei Filamente in einer Farbe:** Jedes bekommt ein eigenes Fach, solange genug passende Rollen drin stecken.
- **Rolle gewechselt, die erste ist noch nicht leer:** Die App teilt nach dem Druckfortschritt und lässt den Rest auf der Rolle. Auf 0 setzt sie eine Rolle nur, wenn ihr Rest nicht gereicht hat oder der Drucker meldet, dass das Filament ausgegangen ist. Wechselt der Drucker hin und her, zählt jeder Abschnitt.
- **Abbruch nach „Rolle verbraucht“:** Die verbrauchte Rolle bleibt verbraucht.
- **Selbst erfasst, während der Drucker noch lief:** Übernimmt danach eine Ersatzrolle, bekommt auch sie ihren Anteil.
- **Proben:** Die App schlägt eine Probe erst vor, wenn keine andere passende Rolle da ist, außer der Drucker meldet ihr Fach. Das gilt auch für die vorgeschlagene Ersatzrolle.
- **€/kg:** Proben zählen nicht mehr mit, in der Statistik, bei „Was kostet das?“, bei Angeboten und in den Lager-Werkzeugen.

Geprüft mit einem nachgestellten Bambu-Drucker, noch nicht an einem echten Gerät.

## 24.12.2026: Zulauf beim Buchen, Datum beim Import, Lagerort beim Umlagern

### Das ändert sich für dich
- **Weniger gebucht als bestellt:** Kürzt du beim Buchen eine Zeile aus dem Zulauf oder löschst sie, bleibt der Rest unterwegs. Die App nennt die Stückzahl. Mit „Rest kommt nicht mehr“ legst du ihn in den Papierkorb.
- **Zwei Geräte, eine Lieferung:** Eine schon gebuchte Lieferung bucht die App kein zweites Mal. Willst du mehr buchen, als noch offen ist, fragt sie nach.
- **Zulauf:** „Erwartet am“ und die Notiz kannst du wieder leeren. Eine Bestellung von heute zeigt „heute“.
- **Datum beim Import:** Ein ungültiges Datum nennt die App mit Zeile und Wert. Kosten und Drucke brauchen ein Datum: Diese Zeile überspringt sie, du berichtigst die Datei und liest sie noch einmal ein. Bei Rollen und Druckern bleibt das Feld leer. Ein leeres Datum wird wie bisher das heutige, die Vorschau nennt die Zahl der Zeilen.
- **Material in der Warteschlange:** Abgebucht wird für alle Drucke des Eintrags, auch für die schon abgehakten. Das Fenster zeigt die Rechnung, die Zahl kannst du ändern. Hakst du den letzten Druck ab und hast noch nichts abgebucht, öffnet sich das Fenster von selbst.
- **Löschen:** Die Rückfragen bei Warteschlange und Kleinteilen sagen jetzt, dass es kein Zurück gibt.
- **Umlaute beim Import:** CSV-Dateien aus Excel ohne UTF-8 liest die App jetzt richtig.
- **Umlagern:** Passen Platzzahl oder Material nicht zum Lagerort, steht ein Hinweis im Fenster, auch beim Bearbeiten einer Rolle. Umlagern kannst du trotzdem.
- **Teilrollen zusammenführen:** Verliehene Rollen nimmt die App nicht mehr mit.
- **Trocknen:** Löschst du einen Eintrag, passt sich „zuletzt getrocknet“ an.
- **„Rückgängig“ nach „Verbraucht“:** Die Rolle ist danach auch wieder luftdicht markiert.
- **Keine Verbindung:** Die Meldung dazu kommt jetzt auf Deutsch.

## 24.12.2026: Einkaufszettel, Restgewicht und kleinere Fehler

### Das ändert sich für dich
- **Einkaufszettel:** Buchst du eine übernommene Position, streicht die App genau ihren Eintrag, auch wenn du Hersteller oder Farbe änderst. Buchst du weniger, bleibt der Rest stehen.
- **Restgewicht:** Trägst du mehr als 10 % über dem Rollengewicht ein, fragt die App mit beiden Zahlen nach.
- **Meldungen in Formularen:** Bei „abc“ oder „-50“ steht jetzt, dass die Zahl nicht stimmt, statt „Pflichtfeld ausfüllen“.
- **Ausgeschaltete Seiten:** Die App verlinkt sie nicht mehr. Wo ein Satz sie nennt, steht der Weg zum Einschalten dabei.
- **Auswahlfelder:** Am Handy und am Tablet zeigen sie ihren Text jetzt ganz, auch in den Stilen Werkstatt und Hoher Kontrast.
- **Kleines:** Das Fenster beim Einkauf heißt „Neues Einkaufsprojekt“. Ein Modell ohne Namen lehnt die App ab. Bei Druckern, Steckdosen, Mailserver, FRITZ!Box, Kamera und den anderen Adressfeldern meldet sie jetzt eine unmögliche IP-Adresse wie 192.168.1.999; Namen wie fritz.box bleiben erlaubt. „Preise laden“ steht nur bei Links, ein leeres Einkaufsprojekt hat keine Sterne-Zeile, und beim Zubehör gibt es kein „Refill“ mehr.

## 24.12.2026: Steckdosen, die gerade nicht antworten

### Das ändert sich für dich
- **Speichern behält deine Zuordnung:** Antwortet eine Steckdose gerade nicht, steht sie unter *Einstellungen › Strom & Steckdosen* mit „antwortet gerade nicht“ und behält ihren Drucker. Du kannst sie ändern oder mit „–“ leeren.
- **Notaus sagt, was an bleibt:** Er nennt jeden Drucker, dessen Steckdose nicht geschaltet hat oder der keine Steckdose hat.
- **Schalten klappt nicht:** Du liest den Grund statt „Interner Fehler“. Meldet Home Assistant, Tasmota oder die FRITZ!Box, dass die Dose nicht geschaltet hat, zählt das als Fehler.
- **Leerlauf:** Lässt sich ein Drucker nicht ausschalten, versucht es die App alle 5 Minuten wieder und sagt es dir beim zweiten Fehlschlag.
- **Weitere Einstellungen bleiben erhalten:** Hygrometer, Ruhezeiten, Mehrfarb-Einheiten, Startseiten und der Drucker eines Eintrags gehen beim Speichern nicht mehr verloren, wenn das Formular sie gerade nicht anzeigen konnte.

## 24.12.2026: Nur ansehen, ausgeschaltete Funktionen, Löschen und lange Namen

### Das ändert sich für dich
- **Nur ansehen:** Das Konto sieht keine Knöpfe und Formulare mehr, die es nicht benutzen darf. Wareneingang, Bestellmail und Mahnungen sind für das Konto nicht mehr offen.
- **Werkstatt:** Links zu Einstellungen, die nur ein Admin ändert, sind weg. Protokoll und Unkostenbeiträge sind nur noch für Admins offen, so wie ihre Daten schon vorher.
- **Ausgeschaltete Funktionen:** Knöpfe und Links dorthin verschwinden. Schaltest du die Funktion ein, sind sie wieder da. Auf „Auf einen Blick“ fehlt dann auch „Letzter Druck“ oder „Termine“.
- **Löschen:** Jede Rückfrage sagt, ob der Eintrag in den Papierkorb kommt oder endgültig weg ist. Gelöschte Druckwünsche kommen nicht in den Papierkorb.
- **Sprung in die Einstellungen:** Fehlt ein Abschnitt, nennt die App die ausgeschaltete Funktion und führt zum Schalter.
- **Lange Namen:** Dateinamen ohne Leerzeichen schieben auf dem Handy nichts mehr aus dem Bild. Lagerorte im Lager stehen ganz da.
- **Preisprüfung:** Klappt sie nicht, bleiben Listen- und Staffelpreise stehen. Die App sagt dann „alte Preise“ statt „geprüft“.
- **Leerspulen:** Ein alter Eintrag mit „Refill aufgebraucht“ wird beim Update richtig übernommen.

## 24.12.2026: Bestellmails mit KI, Doppeltipp, Zeitraffer nach Neustart

### Das ändert sich für dich
- **Bestellmails mit KI:** Die App fand das Lese-Programm nicht und brach bei jeder Mail ab, die KI oder Shop-Erkennung lesen sollten. Jetzt kommen die Posten im Wareneingang an.
- **Bestellnummern mit Bindestrich:** Eine Nummer wie „#PS-2001“ bleibt ganz.
- **Leere Antwort der KI:** Steht darin keine einzige Position, sagt die Karte „Keine Positionen erkannt.“
- **Zweimal getippt:** Knöpfe, die etwas anlegen, zählen oder buchen, sind jetzt gesperrt, solange die App arbeitet. Ein Doppeltipp legt nichts doppelt an.
- **Neustart mitten im Druck:** Der Zeitraffer läuft mit den schon aufgenommenen Bildern weiter. Endet der Druck, während die App aus ist, entsteht das Video nach dem Start aus dem, was da ist.
- **Telegram:** Namen und Fehlertexte mit Zeichen wie < oder & kommen lesbar an.

## 24.12.2026: E-Rechnung, Rückzahlungen, Währungen

### Das ändert sich für dich
- **XRechnung und ZUGFeRD:** Fehlt in einem gestellten Beleg etwas, sagt die Meldung, dass neue Angaben ihn nicht mehr ändern und was du tun kannst.
- **Rückzahlung vor dem Belegdatum:** Die App nimmt sie weiter an. Das Fenster weist darauf hin, dass die Jahresliste sie am früheren Tag zählt.
- **Währungen als Wort:** Die App erkennt zum Beispiel Franken, Pfund, Yen und Złoty. Kennt sie eine Währung nicht, schreibt sie „fremde Währung“.
- **Beleg mit KI lesen:** Liefert die KI nichts Brauchbares, sagt die App das. Beträge wie „1.234,50“ aus der Antwort übernimmt sie richtig.
- **Freitag auf Belegen:** „Fr. 24.12.“ gilt nicht mehr als Franken.

## 24.12.2026: Verstellte Uhr

### Das ändert sich für dich
- **Uhr springt während eines Drucks:** Du stellst die Uhr, oder dein Raspberry Pi holt die Zeit erst nach dem Start: Der laufende Druck bleibt ein Auftrag mit einer Buchung. Vorher konnte die App einen zweiten Auftrag anlegen und bei großen Sprüngen doppelt buchen.
- **Abschaltung im Leerlauf:** Die App zählt die Zeit, die wirklich vergangen ist. Stellst du die Uhr vor, schaltet sie nicht früher ab. Stellst du sie zurück, hält sie alte Messwerte nicht für neu.
- **Sperren und Abfragen:** Nach dem Zurückstellen enden Sperren für falsche Passwörter pünktlich. Kameras, Zeitraffer und die Abfrage der Gast-Pforte laufen weiter.
- **Geplante Sicherungen und Belegarchiv:** Liegt der letzte Lauf in der Zukunft, weil die Uhr falsch ging, läuft der nächste trotzdem zum Termin.
- **Grenze:** Startest du die App neu, während die Uhr weit vorgeht, kann sie das nicht von einer langen Pause unterscheiden. Prüf dann deine offenen Aufträge.

## 24.12.2026: Preise von Proben, Doppeltipp und Namen in Projekten

### Das ändert sich für dich
- **Preise von Proben:** Eine 50-g-Probe zählt beim Einkaufszettel und beim Bestellvorschlag nicht mehr als letzter Preis der Sorte. Auch eine neu erkannte Rolle im AMS übernimmt ihren Preis nicht.
- **„✓ Gedruckt“ zweimal getippt:** Die App zählt ein Stück, und „Rückgängig“ holt es zurück.
- **Kunde anonymisieren:** Die App ersetzt den Namen nur noch als ganzes Wort. Aus „Kaiser-Figur für Kai“ wird „Kaiser-Figur für [Kunde]“.

## 24.12.2026: Namenssuche, Teileliste, Ruhezeiten, fremde Währungen

### Das ändert sich für dich
- **Namen in Freitexten:** Die Suche findet Namen jetzt auch in Drucknamen, in der Warteschlange und in den übrigen Freitexten. Dateinamen, Lagerorte, Geräte, Kunden, Druckwünsche und den Papierkorb zeigt sie an und lässt sie stehen.
- **Teileliste:** Hakst du mit „✓ Gedruckt“ ein Teil ab, bleibt die Gesamtzahl stehen und die gedruckte Zahl steigt. Für Teile, die du vorher abgehakt hast, kennt die App die alte Gesamtzahl nicht.
- **Ruhezeiten:** Passt ein Druck in keine Lücke, plant die App ihn direkt nach der nächsten Ruhezeit und schreibt „läuft in die Ruhezeit“ dazu. Vorher rutschte er um Tage nach hinten.
- **Franken, Pfund, Złoty, Kronen:** Bei Bestellmails und Belegen in diesen Währungen übernimmt die App keine Preise als Euro. Sie nennt die Währung, und du trägst den Betrag in Euro ein.
- **Rolle zurückholen:** Kennt die App den Rest nicht mehr, fragt ein eigener kurzer Dialog danach. Lässt du alles leer, kommt die Rolle ohne Restgewicht zurück.
- **Geänderter Rechnungspreis:** Die Meldung endet mit einem Punkt.

## 24.12.2026: Gast-Pforte, wenn sich in der Werkstatt etwas ändert

### Das ändert sich für dich
- **Neue Fragen zum Material:** Änderst du die Beratungsfragen, während ein Gast einen Wunsch ausfüllt, fragt ihn die Seite noch einmal und sagt warum. Vorher kam er nicht weiter.
- **Farben und Material, die du nicht mehr hast:** Sie bleiben im Wunsch des Gasts stehen, in derselben Reihenfolge, bis er sie selbst abwählt.
- **Mehrere Farben ausgeschaltet:** Ein Wunsch mit mehreren Farben bleibt änderbar. Ein angefangener Wunsch sagt es gleich beim Öffnen.
- **Zwei-Faktor von unterwegs:** Verlangst du ihn, steht der Abschnitt bei Einladung und Zurücksetzen offen und erklärt, warum. Die Meldung beim Anmelden nennt den Weg über einen neuen Link.
- **Code eingetippt und Abschnitt zugeklappt:** Die Seite fragt nach, statt das Konto ohne Zwei-Faktor anzulegen.
- **Pforte neu aufbauen:** Die Notiz kommt ohne die Zeile zur Beratung zurück, Änderungen und Fragen behalten ihre Kennzeichnung. Die App sagt, was nicht zurückkommt.
- **Neuer Link nur mit Adresse:** Fehlt die Adresse der Pforte für Gäste, fragt die App zuerst danach, auch beim Zurücksetzen und bei „Neuen Link schicken“.
- **Kleinigkeiten:** Der Knopf zum Befristen nennt die Zahl der Tage, und die Meldung zur Selbstlöschung ist neu formuliert.

## 24.12.2026: Meldungen und Fenster passen besser

### Das ändert sich für dich
- **Meldungen am Handy:** Die Meldung unten im Bild nutzt jetzt die ganze Breite.
- **Zahlungen im Rechnungsfenster:** Am Handy bleiben Datum und Zahlungsart lesbar, der Knopf rückt darunter.
- **Lange Fenster am PC:** Manche Stile zeigten zwei Scrollbalken. Jetzt ist es einer.
- **Texte berichtigt:** Handbuch, die Kachel „Handbuch & PDFs“, die Gruppe „Druckkosten“ und eine Antwort in der Hilfe nennen die richtigen Orte.

## 24.12.2026: Heizziel ohne Messwert, Inventur, Druckname bei OctoPrint und PrusaLink

### Das ändert sich für dich
- **Drucker meldet nur das Heizziel:** Kommt für Düse oder Bett kein Messwert, behält die App das Ziel und zeigt „–“ statt einer Temperatur. Bei einem Ziel über 50 °C lehnt sie das Ausschalten von Hand ab. Von selbst schaltet sie dann nicht ab. Der Notaus schaltet sofort.
- **Inventur:** Hast du eine Rolle nach dem Abgleich umgelagert, eingelegt, geleert oder gelöscht, lässt „Inventur abschließen“ sie in Ruhe und meldet die Anzahl.
- **OctoPrint:** Beginnt ein Druck, während die App den Drucker abfragt, legt sie keinen zweiten Auftrag ohne Namen mehr an.
- **Abgebrochener Druck ohne Fortschritt:** Kennt die App den Fortschritt nicht, schlägt sie beim Erfassen 0 g vor. Trag die verbrauchte Menge selbst ein. Vorher stand dort das volle Gewicht.
- **Nur das Druckende gesehen:** Die App behauptet nur noch dann, sie sei nicht gelaufen, wenn sie den Drucker wirklich nicht erreicht hatte. Passt ein Druck zeitlich nicht hinter den vorigen, sagt der Buchungsvorschlag das.
- **Druckerfehler während eines Neustarts:** Bricht ein Druck bei Raise3D, PrusaLink oder OctoPrint mit einem Fehler ab, während Layerholm neu startet, schließt die App den Auftrag. Vorher blieb er als laufend stehen.
- **Ohne Dateinamen:** Meldet ein Drucker kurz keinen Dateinamen, bleibt es bei einem Auftrag und einer Fertig-Meldung.
- **Inventur und Leerspulen:** Schreibst du eine Rolle ab, weil du sie nicht findest, kommt keine Leerspule in den Bestand. Holst du die Rolle später zurück, streicht die App nur die Buchung dieser Abschreibung.
- **PrusaLink:** Lassen sich die Angaben zu einem neuen Druck nicht lesen, bekommt er nicht mehr den Dateinamen des Drucks davor.

## 24.12.2026: Einstellungen bleiben gespeichert, Umzug mit Grafiken, klarere Meldungen

### Das ändert sich für dich
- **Haltbarkeit in Tagen:** Die App speichert das Feld jetzt. Vorher stand nach dem Neuladen wieder der alte Wert da.
- **Beispieldaten:** Deine Antwort auf die Steuerfrage und dein Absender bleiben beim Laden und beim Entfernen, wie du sie gesetzt hast.
- **Umzugspaket:** Dein Hintergrundbild und deine Druckgrafik kommen mit. Der Dialog und die Meldung nach dem Einspielen sagen, was im Paket fehlt, auch die Druckdateien aus der Netzwerkfreigabe.
- **Fehlermeldungen:** Sie nennen Felder mit ihrem deutschen Namen.
- **Zahlen:** Die App lehnt einen leeren MwSt.-Satz für Angebote ab und begrenzt Feuchte, Marge, Stromkosten, Einspeisevergütung, Stundensatz, Versand und Verbrauchsmaterial.
- **Speicherplatz:** Die Statusseite warnt ab derselben Grenze, ab der die App Uploads ablehnt. Eigene Bilder lehnt sie bei vollem Speicher ebenfalls ab.
- **Pforte und Wünsche ausschalten:** Die App fragt vorher nach. Gäste können über die Pforte weiter schicken, bis du sie unter *Gäste* sperrst.
- **Protokoll:** Die Einträge stehen auf Deutsch und ohne interne Adressen. Ältere Einträge bleiben, wie sie sind.
- **Freigabe:** Halb hochgeladene Druckdateien aus Layerholm verschwinden beim nächsten Start.
- **Ordner auf der Statusseite:** Nur Admins sehen den Pfad.
- **Assistent:** Erreicht dein Handy die App nicht, zeigt Schritt 3 keinen QR-Code und sagt dir das.
- **Lager als CSV:** Die Status-Spalte steht auf Deutsch. Der Import liest beide Schreibweisen, der Gesamtexport bleibt unverändert.
- **Update-Fenster:** Der Knopf heißt nur dann „Jetzt installieren“, wenn die App das Update selbst einspielen kann. Sonst heißt er „So installierst du“.

## 24.12.2026: Steckdosen bleiben bei ihrem Drucker

### Das ändert sich für dich
- **Steckdose und Drucker:** Eine Steckdose gehört jetzt fest zu einem Drucker, mit Messwerten und Automatik. Vorher wanderte sie zu einem anderen, wenn sich der erste Drucker änderte.
- **Nachfrage nach dem Update:** Weiß die App nicht sicher, welcher Drucker gemeint war, schaltet sie die Steckdose nicht und fragt dich unter Einstellungen › Strom & Steckdosen.
- **Meldungen kommen auch beim zweiten Mal:** Muss die App später noch einmal fragen, etwa nach einer Wiederherstellung, meldet sie sich wieder. Das gilt auch, wenn eine Steckdosenleiste auf eine frühere IP-Adresse zurückwechselt.
- **Zurück auf die vorige Fassung:** Die Zuordnung gilt dort weiter. Beim Drucker, der früher Vorrang hatte, bleibt die Steckdose dort leer, und du wählst sie neu.
- **Alte Schaltknöpfe in Telegram:** Hast du mehrere Drucker, schaltet ein alter Knopf ohne Druckernamen nicht mehr.
- **Mehrere Dateien hochladen:** Was nicht angenommen wurde, steht danach in einem Fenster, bis du es schließt.
- **In die Freigabe legen:** Liegt dort schon eine andere Datei mit diesem Namen, bekommt die neue eine Zahl, und die App nennt den Namen.
- **Kaputte Modelle:** Leere und abgeschnittene Dateien nimmt die Bibliothek nicht mehr an.
- **QR-Deckel und Fachschilder:** Das Fenster zeigt, wohin die Codes führen, und warnt bei einer Adresse, die nur dein Rechner öffnet. Für Rollen, die heiß getrocknet werden, bietet es hitzefeste Deckel an.
- **Aufkleber am Farbmuster:** Die Waage und das Handy erkennen den Link zur Sorte jetzt.
- **Kleinigkeiten:** Ordnernamen mit Schrägstrich werden abgelehnt, die Reparaturliste nennt Ersatzteile und weitere Kosten getrennt, und oben rechts bleibt kein Text der vorigen Seite stehen.

## 24.12.2026: Ordnerwechsel, Port und wenig Arbeitsspeicher

### Das ändert sich für dich
- **Neuer Datenordner:** Ein Update mit `install.sh` stellt die Sicherheitsprüfung der Gast-Pforte, den Schlüsselpfad und die Netzwerkfreigabe auf den neuen Ordner um. Eigene Pfade bleiben, das Skript sagt dir, was zu tun ist.
- **Sicherheitsprüfung der Pforte:** Sie meldet nur noch „bestanden“, wenn sie jeden eingetragenen Ordner geprüft hat.
- **Neuer Port:** Hast du Caddy über `install.sh` eingerichtet, folgt er beim Update dem Port der App.
- **Wenig Arbeitsspeicher:** Unter rund 2 GB warnt das Skript vor dem Virenscanner. Wird der Speicher knapp, beendet Linux zuerst den Scanner und nicht die App.
- **Entfernen:** Die Meldung nennt nur als gelöscht, was wirklich weg ist.

## 24.12.2026: Installationsanleitung neu geordnet

### Das ändert sich für dich
- **Installationsanleitung:** Je Weg (Windows, Linux und Proxmox, Docker und NAS, Home Assistant, Raspberry Pi) stehen die kurzen Schritte oben, die Sonderfälle darunter. Fachwörter sind kurz erklärt.
- **Angaben berichtigt:** Menüwege, Knopfnamen und Grenzen in Installationsanleitung, Einrichtungsheft, HTTPS-Anleitung und bei den Funktionen stimmen mit der App überein.

## 24.12.2026: Hilfe und Anleitungen berichtigt

### Das ändert sich für dich
- **Links in der Hilfe:** Führt ein Link zu einem Abschnitt, dessen Funktion aus ist, nennt die Hilfe die Funktion und bringt dich zum Schalter.
- **Drucker anderer Hersteller:** Der Link dazu öffnet jetzt die Drucker-Einstellungen.
- **Anleitungen:** Knopfnamen, Menüwege und das kleinste Maß für eigene Fach-Clips stimmen mit der App überein. Fachwörter sind kurz erklärt.

## 24.12.2026: Rückgängig beim Verbrauch, Etiketten drucken, „✓ Gedruckt“

### Das ändert sich für dich
- **Rückgängig nach „Verbraucht“:** Holst du eine Rolle zurück, kommt auch der Verbrauch zurück auf den Stand von vorher. Das gilt auch für den Status, die Sammelaktionen und den Papierkorb.
- **Zurückholen:** Eine angebrochene Rolle kommt angebrochen und mit ihrem alten Rest zurück. Kennt die App den Rest nicht, fragt sie dich. Vorher wurde daraus eine neue, volle Rolle.
- **Etiketten öffnen:** Ist ein Etikettendrucker eingerichtet, fragt die App auch auf der Etikettenseite, wohin.
- **Leere Rolle:** Bucht ein Druck auf eine Rolle, die laut App schon leer war, steht das jetzt beim Druck.
- **Nur Proben:** Die Auswertung zeigt für Material und Hersteller ohne Kauf und ohne Ausgaben keine Zeile mehr.
- **Vertippter Rest:** Berichtigst du einen zu niedrig eingetragenen Rest nach oben, zieht die App die Gramm beim letzten Handeintrag wieder ab. Alte Einträge bleiben, wie sie sind.
- **✓ Gedruckt:** Ein Tipp zählt ein Stück herunter, beim letzten Stück ist der Eintrag erledigt. Die Meldung danach bietet *Rückgängig* an.
- **Bestellvorschlag:** Was du von Proben verbrauchst, zählt nicht mehr mit.
- **Fehldrucke in der Druckstatistik:** Bei einem teilweise misslungenen Druck zählt je Material nur der Anteil Ausschuss.
- **Etiketten:** Das Datum steht in jedem Format vollständig da. Lange Namen werden kleiner oder umbrechen, bevor die App sie kürzt.
- **Druckseiten:** Etikettenbogen, Etikettenfenster und Beleg haben oben *Drucken* und *Zurück*. Beides fehlt im Ausdruck.
- **Zahlen:** Kommazahlen stehen auch in Tooltips und Meldungen mit Komma.
- **Auswertung:** Die Fußnote nennt die Proben. Bei den Kosten je Drucker ist gemessener Strom von der Pauschale getrennt benannt.

## 24.12.2026: Abholtermin, Entscheidungen zu Wünschen, gelöschte Gast-Konten

### Das ändert sich für dich
- **Abholtermin:** Du legst nur den Termin fest, den du vor dir siehst. Hat die andere Seite inzwischen einen anderen vorgeschlagen, ändert die App nichts und zeigt dir den neuen. Das gilt auch für Gäste in der Pforte. Bring dafür App und Pforte auf den neuen Stand. Hast du eine Seite noch von vor dem Update offen, lade sie neu und bestätige dann.
- **Wünsche annehmen, ablehnen, löschen:** Ändert ein Gast seinen Wunsch oder schreibt er dir, während du die Karte offen hast, fragt die App dich noch einmal mit dem neuen Stand. Eine getippte Nachricht und ein getippter Ablehnungsgrund bleiben erhalten. Dasselbe gilt für die Liste der Teile.
- **Zurückziehen:** Ist der Druck fertig, kann ein Gast den Wunsch auch von einer alten Seite aus nicht mehr zurückziehen.
- **Abholhinweis:** Ein getippter Hinweis geht mit, wenn du „Abholbereit melden“ ankreuzt oder an der Karte etwas anderes tust.
- **Pforte nicht erreichbar:** Schickst du dann eine Nachricht, sagt die App, dass der Gast sie später bekommt.
- **Rückfrage beantwortet:** Der Gast sieht gleich „Antwort gesendet“ statt weiter „Rückfrage der Werkstatt“.
- **Gesperrte Gäste:** Auf der Wunschkarte steht jetzt, ob der Gast gesperrt oder sein Konto abgelaufen ist.
- **Konto selbst gelöscht:** Löscht ein Gast sein Konto, bekommst du eine Meldung ohne Namen mit der Zahl der angenommenen Wünsche, die damit weggefallen sind. Du kannst sie bei den Benachrichtigungen abschalten.
- **Termine und „In Bearbeitung“:** In Hilfe und Handbuch stand, dass Gäste „Geplant fertig bis“ und „In Bearbeitung“ sehen. Das stimmt nicht. Diese Angaben siehst nur du. Willst du jemandem den Liefertermin zeigen, gib den Stand-Link des Projekts weiter.

## 24.12.2026: Offene Mahngebühr bei bezahlter Rechnung

### Das ändert sich für dich
- **Mahngebühr eintragen:** Ist die Rechnung bezahlt oder storniert und die Mahngebühr noch offen, zeigt das Rechnungsfenster „Mahngebühr offen“ mit dem Betrag. Du trägst die Zahlung dort ein. Vorher fehlte das Feld dafür.
- **Rechnung stellen:** Ändert jemand den vereinbarten Preis, während du das Fenster offen hast, stellt die App keine Rechnung und nennt dir den neuen Preis.
- **Mehrere Farben je Wunsch:** Der Schalter wirkt jetzt auch für Gäste an der Pforte. Ist er aus, wählen sie eine Farbe. Bring dafür App und Pforte auf den neuen Stand.
- **Listen der Rechnungen:** Eine offene Mahngebühr steht jetzt auch neben einer bezahlten Rechnung. Im Rechnungsfenster siehst du, welcher Teil einer Zahlung Mahngebühr war.

## 24.12.2026: Gäste-Seite, neuer Benutzer, Hefte berichtigt

### Das ändert sich für dich
- **Gäste:** „Gast einladen“ steht oben auf der Seite. Die Anleitung zu den Dateien darunter ist zugeklappt.
- **Neuer Benutzer:** Das Fenster erklärt jede Rolle in einem Satz und nennt die Mindestlänge des Passworts.
- **AMS:** Erreicht die App den Drucker nicht, sagt die Seite, wann die Fächer erscheinen.
- **Handbuch und Schnellstart:** viele Knopfnamen, Grenzen und Rechte stimmen jetzt mit der App überein.

## 24.12.2026: Gelöschte Drucke, leere Rollen, zweiter Druck derselben Datei

### Das ändert sich für dich
- **Druck löschen und Filament zurückbuchen:** Hast du die Rolle nach dem Druck gewogen, bleibt sie angebrochen. Vorher stand sie danach als neue, volle Rolle im Lager.
- **Gelöschter Druck im Verbrauch:** Buchst du das Filament zurück, zählt der Druck nicht mehr zum Verbrauch, auch bei einer leeren oder nie gewogenen Rolle.
- **Rolle erst nach dem Druck gewogen:** War ihr Gewicht beim Druck unbekannt, legt das Löschen des Drucks nichts mehr auf die Rolle. Vorher kamen die Gramm obendrauf.
- **Zweiter Druck derselben Datei:** Hat die App das Ende eines Drucks nicht gesehen, bekommt ein späterer Druck derselben Datei einen eigenen Auftrag. Das betrifft vor allem OctoPrint.
- **Leere Rolle:** Kommt beim Löschen eines Drucks kein Filament zurück, bleibt eine leere Rolle leer. Holst du einen Druck zurück, der sie geleert hatte, ist sie nicht mehr im AMS-Fach.

## 24.12.2026: Gleiche Reihenfolge der Nachrichten in App und Pforte

### Das ändert sich für dich
- **Nachrichten zu Wünschen:** App und Gast-Pforte zeigen Fragen und Antworten in derselben Reihenfolge, auch wenn die Pforte kurz nicht erreichbar war oder die Uhren abweichen. Bring dafür App und Pforte auf den neuen Stand. Ist nur eine Seite neu, geht keine Nachricht verloren.

## 24.12.2026: Was erprobt ist, Rollen ohne Preis, Reihenfolge der Nachrichten

### Das ändert sich für dich
- **Erprobt und ungeprüft:** Handbuch, Vorstellung, Einrichtung und Hilfe nennen jetzt, was beim Autor läuft, darunter die Gast-Pforte aus dem Internet und die Waage mit und ohne NFC-Chip. Das Senden an Drucker, Pause und das AMS-Fach vom Handy sind als ungeprüft gekennzeichnet.
- **Zahlen mit Grenzen:** Auch beim Trocken-Hinweis, der Stromwarnung, den Sicherungstagen, Kamera und Zeitraffer, Ladenhütern, Vorlauf, Mahnungen und dem Hintergrundbild nennt die App die Grenzen und speichert nichts außerhalb davon.
- **Mahngebühren:** Die erste Stufe bleibt kostenlos. Trägst du dort einen Betrag ein, lehnt die App ihn ab.
- **Rolle ohne Preis:** Unter Vorschau, Druck, Projektkosten und Kalkulation steht, dass ihr Material mit 0 € zählt, mit Link zur Rolle.
- **Nachrichten zu Wünschen:** In der App stehen Nachrichten von Gästen jetzt nach der Zeit, zu der sie in der Pforte ankamen, nicht nach dem Zeitpunkt, an dem die App sie abgeholt hat.

## 24.12.2026: Gäste löschen, Grenzen in den Einstellungen, Preise

### Das musst du tun
- **Eigener Datenordner unter Linux:** Nach dem Update darf der Dienst wieder in deinen Ordner schreiben. Hat das Update früher den Standardordner `/var/lib/layerholm` angelegt, bleibt er liegen. Nutzt du ihn nicht, kannst du ihn selbst prüfen und entfernen.

### Das ändert sich für dich
- **Gast löschen:** Die Kopie seiner Datei im Freigabe-Ordner der Druckdateien verschwindet mit, wenn der Inhalt noch gleich ist und kein anderer Eintrag sie braucht. Geänderte Dateien bleiben.
- **Gäste ohne Pforte:** *Mehr › Gäste* listet gespeicherte Gäste auch ohne Pforte. Du lädst die Auskunft herunter oder löschst sie.
- **Eigener Datenordner:** Das Update legt den Standardordner nicht mehr an.
- **Zahlen mit Grenzen:** Zahlungsziel, neue Zahlungsfrist, Aufträge je Tag und Druckstunden lehnt die App außerhalb der Grenzen ab und nennt sie. Vorher ersetzte sie den Wert still.
- **Ohne Preis:** Rollen, Hotends und Druckplatten ohne Preis zeigen „ohne Preis“. Letzter Kauf und Durchschnitte zählen sie nicht.
- **Einkauf:** In den Reitern stehen Symbol, Wort und Zahl wieder mit Abstand.
- **Hilfe und Handbuch:** Sie nennen die Grenze bei einem zweiten Druck derselben Datei, während die App aus ist.

## 24.12.2026: Steuersatz erfragen, Kunden-Adressen beim Admin

### Das musst du tun
- **„Ich verkaufe“ ohne Steuersatz:** Unter *Einstellungen › Rechnungen & Angebote* steht ein Hinweis. Trag den Satz unter *Einstellungen › Druckkosten* ein oder hake „Kleinunternehmer“ an.
- **Werkstatt-Konten:** E-Mail-Adressen von Kunden trägt jetzt nur ein Admin ein. Bitte prüfe als Admin die gespeicherten Adressen einmal.

### Das ändert sich für dich
- **Steuersatz:** Wählst du „Ich verkaufe“, fragt die App nach 19 %, 7 %, Kleinunternehmer oder deinem eigenen Satz. Nichts ist vorgewählt. Hast du schon etwas eingestellt, fragt sie nicht.
- **Kein Angebot mit 0 % aus Versehen:** Ohne Antwort kopiert die Kalkulation keinen Angebotstext ohne Umsatzsteuer. Als Kleinunternehmer rechnet die Kalkulation ohne Umsatzsteuer.
- **E-Mail-Adresse von Kunden:** Für Werkstatt und API-Schlüssel ist das Feld gesperrt. Neue Adressen kommen nur noch über einen Admin hinein. Den Rest der Kundenkarte speichern sie wie bisher.

## 24.12.2026: Jahresliste bei Gutschrift und Mahngebühr

### Das musst du tun
- **Nur wenn du Mahngebühren berechnest oder Zahlungen zurückgenommen hast:** Lade die Jahresliste neu und gib sie bei Bedarf deiner Steuerberatung. Die USt kann sich ändern, auch für ein vergangenes Jahr.

### Das ändert sich für dich
- **Jahresliste:** Deckt schon gezahltes Geld eine offene Mahngebühr, zieht die Liste die USt auf diesen Teil in einer Zeile „Korrektur“ ab. Die Zeile hat keinen Geldbetrag und nennt die Rechnungsnummer. Nimmst du eine Zahlung zurück und Geld aus der Gebühr zählt wieder zur Rechnung, rechnet eine solche Zeile die USt dazu. Die App ersetzt keine Steuerberatung.
- **Zurückgenommene Zahlungen:** Hast du danach eine Zahlung mit früherem Datum eingetragen, fehlte in der Jahresliste manchmal USt. Jetzt stimmt sie.

## 24.12.2026: Sprünge in den Einstellungen, angebrochene Rollen, Deckel, Gast-Seite

### Das ändert sich für dich
- **Sprünge in die Einstellungen:** Ein Link landet am Anfang des Formulars, das du ausfüllen sollst, auch wenn die Seite noch lädt.
- **Neue Rolle mit Rest:** Fehlen mehr als 5 % und mehr als 20 g (bei Proben mehr als 5 g), gilt die Rolle als angebrochen, auch beim Import. Bisher blieb sie oft „neu“.
- **Probe:** Wählst du 50 g oder weniger, setzt die App den Haken „Probe“.
- **Deckel:** Nach Deckeln fragt die App nur, wenn du welche benutzt. Das Fenster erklärt, was ein Deckel ist, und hat „Nicht mehr fragen“.
- **Was ist neu?** Von selbst zeigt die App nur, was nach deiner Installation dazukam.
- **Abgeschaltete Funktionen:** Die Kacheln unter *Mehr* nennen sie nicht mehr. „Waage selbst bauen“ verschwindet, wenn du die Waage abschaltest. Die Suche in der Funktionsliste bleibt beim Umschalten stehen.
- **Knöpfe:** Unter den Symbolen an Rollen und Einkaufsposten steht ein kurzes Wort.
- **Meldungen:** „Rückgängig“ ist auch im dunklen Modus lesbar. Ein Drucker nennt das Feld, das fehlt, und bei „nicht erreichbar“, was du prüfen kannst.
- **Gast-Pforte:** Ohne Pforte nennt *Mehr › Gäste* zuerst den einen Schritt für deine Installation.
- **Für deine Gäste:** Die Seite sagt nur dann, dass Fotos nicht gehen, wenn sie nicht gehen. Jede Passwortregel zeigt „Pflicht“ oder „empfohlen“. Farbpunkte stehen nur bei bekannter Farbe. „Bitte beraten“ überschreibt den gewählten Einsatzzweck nicht.
- **Am Handy:** *Druck erfassen* weist dich auf „Von Hand eintragen“ hin. Die Hilfe nennt ntfy auch für das iPhone.

## 24.12.2026: Löschen räumt gründlicher auf und lässt fremde Dateien liegen

### Das musst du tun
- Nichts. Nutzt du unter Docker oder im Add-on für die Druckdateien eine Verknüpfung (Link), stelle den Ordner selbst ein. Sonst startet Layerholm nicht und nennt dir den Grund.

### Das ändert sich für dich
- „Nur ansehen“ und API-Leseschlüssel sehen nicht mehr, was du bezahlt hast. Die App zeigt ihnen keine Beträge in Wareneingang, Zulauf, Kosten, Zubehör und Papierkorb. Den Preis an Rolle, Hotend und Druckplatte und die Druckkosten sehen sie weiter.
- **Deinstallieren** (Windows und Linux) löscht nur Dateien, die Layerholm angelegt hat. Liegt in einem Ordner noch etwas von dir, bleibt er stehen, und du siehst seinen Namen. Eigene Ordner für Druckdateien oder Bibliothek nennt das Skript am Ende.
- Unter Windows beendet die Deinstallation nur noch den eigenen Server. Andere Programme auf demselben Port laufen weiter.
- Linux: Hast du den Datenordner verlegt, berücksichtigen Entfernen, Zurückrollen und die Platzprüfung deinen Ordner.
- Linux: Vor einem Update probiert `install.sh` die neue Version als App-Benutzer aus, nicht mehr mit allen Rechten.
- **Gast löschen** entfernt auch Kamerafotos, Zeitraffer und die Kopien im Druckarchiv, die zu seinen Wünschen gehören.
- **Kunde anonymisieren** leert die Beschriftungen der Angebotsfotos und Namen an Unkostenbeiträgen. Die Namenssuche findet auch Beschriftungen.
- Wer nur ansehen darf, sieht den Namen hinter „verliehen an“ nirgends mehr, auch nicht in Wareneingängen.
- Die Gast-Pforte prüft ihre Programmdateien vollständiger. Nach dem Update meldet die App deshalb nichts.

## 24.12.2026: Ein Preis für Angebot und Rechnung

### Das musst du tun
- **Nur wenn du die Variable `KI_PYTHON` selbst gesetzt hast:** Sie heißt jetzt `LAYERHOLM_PYTHON`. Der alte Name gilt weiter, die App nennt ihn beim Start.

### Das ändert sich für dich
- **Vereinbarter Preis:** Angebot (Druck, PDF, E-Mail), Rechnung, Tafel, Kundenübersicht und Projektliste nennen diesen Betrag. Bisher nahm das Angebot aus dem Projektfenster die Kalkulation. Ohne vereinbarten Preis bleibt die Kalkulation der Vorschlag.
- **Unlesbare Zahlen:** „Was kostet das?“, die Kalkulation, der Druck, die Kleinteile und die Etikettendrucker sagen dir, was nicht passt. Bisher rechneten sie mit 0 oder einem Ersatzwert.
- **Kosten:** Ein Kaufdatum in der Zukunft und ein „Garantie bis“ vor dem Kauf nimmt die App nicht mehr an. Eine Gutschrift trägst du mit Minus ein.
- **Garantie aus dem Zulauf:** 31.08. plus 6 Monate ergibt jetzt den letzten Tag im Februar. Bisher kam ein Tag im März heraus.
- **Kleinigkeiten:** Im Zahlungsfeld der Rechnung stehen Cent zweistellig (89,50). Eine unlesbare Mahnpauschale in den Einstellungen lehnt die App ab.
- **KI für Bestellmails:** Bei einer unbrauchbaren, leeren, abgeschnittenen oder zu großen Antwort und bei Fehlern des Servers bekommst du einen deutschen Satz.

## 24.12.2026: Dateien und Adressen strenger geprüft

### Das ändert sich für dich
- **3MF-Dateien:** Eine beschädigte oder widersprüchlich aufgebaute Datei lehnt die App ab und nennt den Grund. Normale Dateien aus deinem Slicer nimmt sie wie bisher an.
- **Dateien von Gästen:** Bricht die Prüfung einer Datei immer wieder ab, lehnt die App sie nach sechs Versuchen ab.
- **KI für Kaufbelege:** Als Heimnetz zählen IP-Adressen aus deinem Netz und Namen wie `nas.local` oder `ollama`. Bei jedem anderen Namen schwärzt die App deine Daten im Beleg, sofern du das nicht abgeschaltet hast. Das gilt jetzt auch für Ollama auf einem fremden Server, dort zusätzlich für Bestellmails.
- **Windows-Setup:** Beim Bauen prüfen wir jetzt, ob Node.js und der Dienst-Helfer WinSW genau die erwarteten Dateien sind.

## 24.12.2026: Besser lesbar und leichter zu treffen

### Das ändert sich für dich
- **Anmeldung und erster Start:** Neue Geräte sehen schon hier den Stil, den die Werkstatt für neue Geräte eingestellt hat. Hast du selbst einen gewählt, behältst du ihn.
- **Lesbarkeit:** „Fällig“ im gewählten Drucker bei der Wartung, offene Abzeichen und das Türkis auf den Gast- und Bestellseiten haben mehr Kontrast.
- **Zum Antippen:** Die Plus- und Minusknöpfe im Zulauf, einzelne Links und Häkchenzeilen sind größer.
- **Am Handy:** Lange Beispieltexte und Auswahllisten sind nicht mehr abgeschnitten. Die Kalenderpfeile bleiben in einer Zeile.
- **Fenster:** Wo zwei Knöpfe dasselbe taten, steht jetzt einer.
- **Waage selbst bauen:** Die Seite nennt die Version der Firmware, die du herunterlädst. Kursive Wörter erscheinen ohne Sternchen.
- **Hefte:** Das Titelbild ist ganz zu sehen, und einige Bilder zeigen die Stelle, um die es im Text geht, größer.

## 24.12.2026: Gäste und Meldungen

### Das ändert sich für dich
- **Gäste:** Ein Gast kann auch nach dem neuen Laden der Seite Fotos an eine Nachricht hängen. Nach der Abholung verschwindet der Termin, und die Wunschkarte bietet keinen neuen mehr an.
- **„Fertig bis“:** Das Fenster sagt vorher, dass der Termin ein Projekt braucht und Layerholm es notfalls anlegt.
- **Hinweise an Wünschen:** Nach dem Zurückziehen nennt die Karte nur, was noch da ist. Ist die Pforte nicht erreichbar, verspricht die Abholung keine 20 Sekunden mehr. Die Upload-Zeile nennt keine Grenzen für Gäste mehr.
- **Telegram:** „petg blau“ ohne passende Rolle beantwortet der Bot mit „Keine Rolle gefunden“. In der Gruppe verweisen Meldungen nicht mehr auf Knöpfe, die dort fehlen. `/kosten` nennt den Monat als Wort.
- **Status und Ruhezeit:** Fehlerzeilen nennen den Weg nur einmal. „Signaturen von heute“ gilt nur für den heutigen Tag. Einstellungen und Handbuch nennen dieselbe Liste dringender Meldungen.
- **E-Mail:** Lehnt der Mailserver eine Meldung wegen ihres Inhalts oder ihrer Größe ab, hält sie die anderen nicht mehr auf.
- **Hilfe und Handbuch:** Grenzen für Gast-Dateien, Protokoll bei verworfenen Meldungen, Benachrichtigungen zu Wünschen und die Grenze für neue Einladungslinks stimmen jetzt.

## 24.12.2026: Getipptes bleibt, erste Rechnung ohne Umweg

### Das ändert sich für dich
- **Getipptes geht nicht verloren:** Tippst du in einem Fenster etwas ein und drückst dann einen anderen Knopf darin, speichert die App erst. Passt eine Eingabe nicht, bleibst du im Fenster. In Fenstern, die mehr tun als speichern, fragt sie vorher.
- **Neue Rechnung:** Fehlt ein passender Auftrag, legst du ihn mit Kunde und Preis direkt dort an. Danach kommt die Rechnung. Die Kundenkarte hat jetzt „Auftrag anlegen“ und „Rechnung stellen“.
- **Druck ohne Gramm:** Die App fragt vor dem Speichern nach. Vergessenes Filament trägst du am gespeicherten Druck nach, mit „Rückgängig“.
- **Proben** zählen in keiner Rollenzahl mehr, so wie im Lager.
- **Rechnung:** Ohne eingestellten Steuersatz wählst du ihn selbst, die App wählt nicht mehr 0 % vor. „PDF“ ist der Hauptknopf, bei ZUGFeRD und XRechnung steht, für wen sie sind.
- In der Druckliste steht die mitgelieferte „Druckplatte“ nicht mehr hinter jedem Druck.

## 24.12.2026: Zurück-Taste, Zeitraffer beim richtigen Druck, verliehene Rollen

### Das musst du tun
- **Nur mit Creality, MMU oder Toolchanger:** Heißt eine Einheit bei dir noch „AMS Lite“, stell unter *Einstellungen › Drucker & AMS* Typ und Name um. Neue Einheiten heißen von selbst richtig.

### Das ändert sich für dich
- **Zurück-Taste:** Ein offenes Fenster schließt jetzt zuerst. Hast du etwas eingetippt, fragt die App vorher.
- **Zeitraffer:** Das Video gehört zu dem Druck, der während der Aufnahme lief. Bisher konnte es bei einem älteren Druck landen. Ist der Auftrag noch nicht gebucht, wartet das Video auf ihn.
- **Inventur:** Verliehene Rollen stehen getrennt und zählen nicht als fehlend. Der Tauschvorschlag in der Warteschlange schlägt sie nicht mehr vor.
- **Creality, MMU, Toolchanger:** Die Einheiten heißen CFS, MMU oder Toolchanger.
- **Drucker ohne Einrichtung:** Die App nennt kein Modell mehr, das sie nicht kennt, und schlägt keine Wartung für eine Mehrfarb-Einheit vor, die es vielleicht nicht gibt. Die Beispiel-Drucker haben jetzt ihr Modell.
- **Tastatur:** Fächer der AMS-Zeichnung und Einträge im Kalender öffnest du mit Enter oder Leertaste.
- **Ausgeblendete Einstellungen:** Führt ein Link dorthin, zeigt die App den Schalter der Funktion. Die Luftfeuchte führt zu den Zugängen für Home Assistant.
- **Meldungen:** Die Kamera-Meldung nennt nur noch den Anschluss deines Druckers. „Auf einen Blick“ zeigt Prozent nur beim Drucken. Düsenmaße stehen mit Komma.

## 24.12.2026: Auskunft für Gäste, Zugänge löschen

### Das ändert sich für dich
- **Auskunft für Gäste:** Auf der Seite *Gäste* steht bei jedem Gast wieder „Auskunft herunterladen“ (Art. 15 DSGVO). Die Datei enthält Konto, Wünsche und Nachrichten. Neu dabei sind Einladung, Link zum Zurücksetzen und gelöschte Wünsche, an denen noch ein Projekt oder Auftrag hängt.
- **Schlüssel und Passwörter löschen:** In den Einstellungen löschst du gespeicherte Zugänge jetzt per Knopf, etwa für Home Assistant, FRITZ!Box, Telegram, den KI-Dienst, Drucker, Shelly Cloud, Netzlaufwerke und MQTT. Die App fragt vorher nach.

## 24.12.2026: Start, große Modelle und lange Listen

### Das ändert sich für dich
- **Zweiter Start:** Läuft Layerholm oder die Gast-Pforte schon mit demselben Datenordner, beendet sich der zweite Start mit einem Satz. Bisher hat er laufende Uploads gelöscht.
- **Port und Adresse:** Ist der Port belegt, die Adresse nicht vorhanden oder der Port nicht erlaubt, nennt Layerholm den Grund und was du tun kannst. Danach startet der Dienst neu.
- **Schreibrecht:** Darf Layerholm die Datenbank nicht beschreiben, steht der Pfad in der Meldung.
- **Große 3D-Dateien:** Die App bleibt bedienbar, während sie eine Datei liest. Ist die Datei entpackt größer als 200 MB, zeigt sie statt der 3D-Ansicht einen Hinweis.
- **Modell-Bibliothek:** Du siehst zuerst 100 Modelle und lädst mit einem Knopf weitere. Suche und Filter finden weiter alle.
- **Uhr:** Liegt eine Zeit in der Zukunft, etwa bei der Sicherung, steht das so da und der Status warnt. Bisher stand dort „vor -3670084 min“ mit grünem Haken.

## 24.12.2026: Umsatzsteuer in der Jahresliste stimmt bei Storno, Gutschrift und Erstattung

### Das musst du tun
- **Nur wenn du die Jahresliste schon fürs Finanzamt genutzt hast:** Lade sie neu herunter und vergleiche die Spalte „darin USt“, falls einer dieser Fälle vorkam:
  - Zahlung und danach am selben Tag Storno oder Gutschrift
  - Gutschrift ohne Erstattung, dann Storno mit einer Erstattung für beides
  - Teilzahlung, dann eine größere Gutschrift mit Erstattung (ein Cent Unterschied)
  - Erstattung mit einem Datum vor der Zahlung oder vor dem Beleg
  - Zurückgenommene Zahlung bei einer Rechnung mit bezahlter Mahngebühr (wenige Cent)

  Weichen die neuen Werte von deiner Voranmeldung ab, frag deine Steuerberatung. In der App musst du nichts ändern, sie rechnet die Liste bei jedem Herunterladen neu.
- **Nur wenn du die CSV des Rechnungsausgangsbuchs summiert hast:** „bezahlt €“ zeigt Erstattungen jetzt mit Minus. Bisher standen sie als Plus da, deine Summe war zu hoch.

### Das ändert sich für dich
- **Jahresliste:** Bei gleichem Datum zählt, was du zuerst gebucht hast. Hast du alles erstattet, bleibt keine Umsatzsteuer übrig.
- **Bezahlte Rechnung:** Buchst du noch eine Zahlung, meldet die App „Die Rechnung ist schon bezahlt“ statt „Offen sind nur noch 0,00 €“.

## 24.12.2026: Doppelte Auftragsnummern, Meldungen und alte Sicherungen

### Das ändert sich für dich
- **Wiederholte Auftragsnummer:** Fängt dein Drucker wieder von vorn zu zählen an, legt die App für den neuen Druck einen eigenen Auftrag an. Bisher hielt sie ihn für den alten und buchte nichts. Kann sie nicht erkennen, ob es derselbe Druck ist, bucht sie nicht selbst. Du findest ihn unter „Drucker › Druck erfassen“ bei „Vom Drucker“.
- **Nach „Ende nicht gesehen“:** Druckt der Drucker weiter, bekommst du am Ende wieder die Meldung „Druck fertig“. Die Knöpfe der alten Meldung bewerten keinen laufenden Druck.
- **Alte Sicherung zurückspielen:** Die App bringt die Daten sofort auf den neuen Stand, etwa „Fach“ statt „Slot“. Ein Neustart ist dafür nicht mehr nötig. Bei einem Umzug übernimmt sie auch alte Kaufbelege.
- **Falsche Uhr im Drucker:** Liegt die Zeit deines Druckers weit daneben, nimmt die App ihre eigene. So landet der Druck im richtigen Monat.

## 24.12.2026: Virensignaturen erst mit der Gast-Pforte, Auskunft mit Drucken

### Das musst du tun
- **Nur bei einer neuen Installation unter Linux oder Proxmox mit Druckwünschen ohne Gast-Pforte:** Schalte den Download der Virensignaturen ein: `sudo systemctl enable --now clamav-freshclam`. *Mehr › Status* nennt den Befehl auch. Bei einem Update bleibt alles, wie es ist.

### Das ändert sich für dich
- **Virenscanner:** Eine neue Installation ohne Gast-Pforte lädt keine Virensignaturen mehr. Schaltest du die Pforte ein, lädt ClamAV sie von selbst.
- **Kunden-Auskunft:** Die Datei nennt jetzt auch Drucke, Warteschlange, Angebotsfotos (Beschriftung und Größe), Papierkorb, Protokollzeilen und wartende Meldungen des Kunden.
- **Datenschutztexte:** Gast-Pforte und Beispiel-Erklärung nennen Telegram, ntfy, Mail und Webhooks als Dienste, die Meldungen sehen. Die Vorlage zum Verarbeitungsverzeichnis, Haftungshinweise, Sicherheitsseite und das Quelltext-Angebot im Docker-Abbild sind genauer.

## 24.12.2026: Windows-Setup bleibt in seinen Ordnern <!-- operators-only -->

### Das ändert sich für dich
- **Ordnerverknüpfungen (Junctions):** Liegt im Datenordner, im Ordner der Gast-Pforte oder im Programmordner eine Verknüpfung auf einen anderen Ordner, lässt das Setup die Dateien dahinter jetzt in Ruhe. Bisher hat es dort Besitzer und Rechte neu gesetzt.
- **Letzte Seite des Setups:** Hat das Setup einen alten Datenordner umbenannt, nennt die Seite den neuen Ort jetzt in einer Zeile. Das Häkchen „Layerholm jetzt im Browser öffnen“ bleibt dadurch sichtbar.

## 24.12.2026: Alle Texte durchgesehen

### Das ändert sich für dich
- **Texte:** Hilfe, Anleitungen, Meldungen und Beschriftungen sind durchgesehen, kürzer und verständlicher.
- **AMS:** Die App sagt jetzt durchgehend „Fach“. Bisher stand an manchen Stellen „Slot“. Den Ort deiner Rollen im AMS benennt sie beim ersten Start um, aus „AMS 1 · Slot 2“ wird „AMS 1 · Fach 2“.
- **Knopf „Tafel“:** Bei Kunden und Rechnungen heißt er jetzt wie die Seite, zu der er führt. Bisher hieß er „Aufträge“.

## 23.12.2026: Import, fremde Rollen im AMS, Adressen anderer Dienste

### Das musst du tun
- **Nur wenn eine eingetragene Adresse weiterleitet:** Betrifft Home Assistant, PV, Luftfeuchte, Steckdosen, die Shelly Cloud und ntfy. Die App folgt der Weiterleitung nicht mehr und meldet „die Adresse leitet weiter“. Trag dann die Zieladresse ein.

### Das ändert sich für dich
- **Import:** Nach dem Einlesen zeigt ein Fenster zu jeder übersprungenen Zeile die Nummer und den Grund. Bei vielen Zeilen siehst du die ersten acht und die Zahl der übrigen.
- **Fremde Rolle im AMS:** Hast du keine passende Rolle im Lager, legst du sie direkt aus der Frage an. Material, Farbe und Rest vom Drucker stehen schon im Formular, und nach dem Speichern liegt die Rolle im Fach. „Nicht übernehmen“ bleibt als zweite Wahl.
- **Meldungen bei offenem Fenster:** Lehnt die App beim Speichern etwas ab, siehst du die Meldung jetzt über dem Fenster. Bisher lag sie dahinter, am Handy unsichtbar.
- **Namen:** Aus „PLA PLA Basic“ wird „PLA Basic“.
- **Hinweis zum Bambu-Zugangscode:** Den LAN-Modus mit Entwicklermodus brauchst du erst, wenn der Drucker trotz richtigem Code ablehnt.
- **Schutz deiner Zugangsdaten:** Token, Schlüssel und Nachrichten gehen nur an die Adresse, die du eingetragen hast.
- **Überlange Antworten:** Schickt ein Gerät oder ein Dienst viel mehr Daten als üblich, bricht die App ab und meldet es. So kann eine falsche Adresse den Speicher nicht füllen.
- **Webhook und ntfy:** Eine Adresse mit Benutzer und Passwort darin (name:passwort@…) lehnt die App beim Speichern ab. Bisher nahm sie die Adresse an, und keine Meldung kam an.
- **Kaufbeleg mit bekannter Nummer:** Hängt ein Gerät als einziges an einem anderen Beleg, sagt die App das sofort. Bisher fragte sie erst, ob du trotzdem buchen willst, und lehnte danach ab.
- **Scannen:** Ist die gewählte Datei kein Bild, sagt die App das auf Deutsch.

## 23.12.2026: Schnellere lange Listen am Handy, volle Platte

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Lange Listen am Handy:** Kosten, Einkauf und Druckwünsche zeigen zuerst die oberen Einträge und ergänzen den Rest gleich danach.
- **Einstellungen:** Sie öffnen schneller, weil die Symbolauswahl erst entsteht, wenn du *Darstellung* aufklappst.
- **Speicher voll oder keine Schreibrechte:** Die App nennt jetzt die Ursache. Bisher stand dort oft „Interner Fehler“.
- **Fotos und Modelle:** Scheitert das Speichern, bleibt das bisherige Foto oder die bisherige Datei erhalten. Bisher konnte eine halbe Datei zurückbleiben oder die alte weg sein.
- **Fotos in der nächtlichen Sicherung:** Kann die App das Paket mit Fotos und Clips nicht schreiben, bekommst du eine Meldung.
- **Bibliothek umziehen:** Bricht der Umzug ab, räumt die App die halbe Kopie weg. Du kannst es noch einmal versuchen.
- **Update bei voller Platte:** Kann die App die Datenbank beim Start nicht anpassen, steht der Grund auf Deutsch im Protokoll des Dienstes. Deine Daten bleiben, wie sie waren.

## 23.12.2026: Abgebrochene Updates und Rechte an den Ordnern unter Windows

### Das musst du tun
- **Windows:** Führe das neue Setup einmal aus. Es schließt den Programmordner und setzt die Rechte am Datenordner neu. Eigene Rechte, die du Dateien im Datenordner gegeben hast, fallen dabei weg.
- **Windows, Wahl „alle Benutzer dürfen lesen“:** Andere Konten auf diesem PC können die Daten danach nur noch lesen. Außerhalb von `C:\ProgramData` konnten sie bisher auch ändern.

### Das ändert sich für dich
- **Update unter Linux bricht ab:** Reißt die Verbindung ab, hältst du den Dienst an oder ist der Datenträger voll, holt `install.sh` die vorige Fassung zurück und startet sie. Bisher konnte Layerholm danach aus bleiben oder die neue Fassung ungeprüft laufen. Was das Skript in dieser Zeit meldet, steht in `/var/log/layerholm-install.log`.
- **Programmordner unter Windows:** Nur Administratoren dürfen ihn ändern, auch wenn er nicht unter `C:\Programme` liegt. Liegen im gewählten Ordner schon fremde Dateien, die andere Benutzer ändern dürfen, installiert das Setup nicht dorthin.
- **Vorbereiteter Datenordner:** Findet das Setup vor der ersten Installation einen Datenordner, den kein Administrator angelegt hat, benennt es ihn um (Endung `.fremd-` mit Datum) und sagt dir, wo er liegt. Gelöscht wird nichts. Deine Daten bei einem Update oder einer neuen Installation rührt es nicht an.
- **Datenordner:** Ein ganzes Laufwerk oder ein Ordner mit anderen Dateien wird nicht mehr als Datenordner angenommen.
- **Update unter Linux hart abgebrochen** (Stromausfall, Prozess beendet): `install.sh --rollback` geht jetzt genau eine Fassung zurück, nicht zwei. Die Gast-Pforte geht mit zurück.
- **Volle Platte:** `install.sh` prüft vor dem Austausch, ob genug Platz frei ist, und sagt dir sonst, wie viel fehlt. Halb kopierte Ordner bleiben nicht liegen.
- **Zurück auf die vorige Fassung:** Dateien, die dabei umgestellt werden, gehören danach wieder der App.
- **Arbeitsspeicher:** Die Installationsanleitung nennt jetzt 150 bis 300 MB für die App, vorher 50 bis 100 MB.
- **Schlüssel der Gast-Pforte und Einrichtungscode:** `install.sh` und der Start unter Docker folgen keiner Verknüpfung mehr, die im Datenordner liegt.

## 23.12.2026: Meldungen kommen einmal an, alte Fenster ändern keine Wünsche

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Nach einer Störung:** War Telegram, ntfy, E-Mail oder ein Webhook weg, bekommst du die wartenden Meldungen jetzt in ihrer Reihenfolge und jede einmal. Bisher konnte eine doppelt kommen oder eine neue eine alte überholen. Dringende Meldungen gehen weiter sofort raus. Startet die App genau während des Sendens neu, kann eine Meldung zweimal kommen.
- **Abgeschaltete Meldungen:** Schaltest du eine Art ab, schickt die App auch die wartenden dieser Art nicht mehr.
- **Einstellungen der Meldungen und E-Mail:** Ist ein Feld falsch, speichert die App gar nichts. Gib bei der Ruhezeit beide Zeiten an oder keine.
- **Druckwünsche:** Hat sich ein Wunsch geändert, seit du die Seite geöffnet hast, sagt dir die App das und lädt neu. Einen zurückgezogenen Wunsch kann niemand mehr annehmen, ablehnen oder in ein Projekt legen. Zweimal „Annehmen“ legt nur einen Eintrag in die Warteschlange.
- **Meldungen zu Gast-Wünschen:** Der Text passt jetzt dazu, was passiert ist: Rückzug vor oder nach dem Annehmen, Antwort auf deine Rückfrage oder eine neue Nachricht.
- **Telegram:** /wuensche zeigt auch geänderte Wünsche und offene Rückfragen. In der Gruppe nennt /hilfe nur die Befehle, die dort gehen. /fehler nennt keine Namen von Konten mehr. /kosten versteht Monatsnamen wie „/kosten Oktober“ und meldet einen Monat, den es nicht gibt. Ohne eingerichtete KI schreibt der Bot nicht mehr zuerst „Moment“.
- **Gast-Pforte, falsche Uhrzeit:** Weichen die Uhren von App und Pforte weit ab, steht das jetzt beim Fehler der Verbindung.
- **Gast-Pforte am Handy:** Lange Titel brechen um.

## 23.12.2026: Schnellstart auf vier Seiten

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Neues Heft „Schnellstart“:** Vier Seiten mit Bildern, von der Installation bis zum ersten gebuchten Druck. Du findest es unter *Mehr › Handbuch & PDFs* und in der Hilfe ganz oben.
- **Handbuch und Einrichtung** sind zum Nachschlagen. Du musst sie nicht am Stück lesen.

## 23.12.2026: Drucke nach einem Neustart, Zahlenfelder, Mond bei Meldungen

### Das musst du tun
- **Nichts.** Siehst du bei einem Druck „Ende nicht gesehen“, prüfe die gebuchte Menge.

### Das ändert sich für dich
- **Neustart während eines Drucks:** Startest du die App neu, erkennt sie den laufenden Druck wieder, auch wenn dein Drucker keine Auftragsnummer meldet. Bisher legte sie ihn ein zweites Mal an und buchte doppelt.
- **Druck endet, während die App aus ist:** Die App sagt, dass sie das Ende nicht gesehen hat, und bittet dich um eine Bewertung. Ist der Drucker aus oder nicht erreichbar, wartet sie.
- **Gleicher Dateiname:** Kann die App einen zweiten Druck nicht vom ersten unterscheiden, bucht sie ihn erst, wenn du ihn selbst erfasst.
- **Zahlenfelder:** Tippst du etwas ein, das keine Zahl ist, oder eine Zahl außerhalb der Grenzen, sagt die App, welches Feld nicht passt, und speichert nichts. Bisher stand danach oft 0, 1000 g oder ein leeres Feld da.
- **Rollengewicht:** Du kannst es nicht mehr leeren oder auf 0 setzen.
- **Listen aus einer Datei:** Steht in einer Zeile bei Menge, Gewicht oder Preis keine Zahl, lässt die App die Zeile aus und nennt den Grund.
- **Meldungen:** Das Mond-Zeichen steht nur noch vor Meldungen, die wegen deiner Ruhezeit warten mussten. Nach einer Störung nachgeschickte tragen nur die Uhrzeit.

## 23.12.2026: Drucker ausschalten, Waage, Leerspulen und Import

### Das musst du tun
- **Nur mit PrusaLink und automatischem Ausschalten:** Die App schaltet diesen Drucker nicht mehr von selbst aus. PrusaLink nennt eine einzige Düsentemperatur, weitere Werkzeugköpfe bleiben unsichtbar. Schalte ihn selbst aus und bestätige die Rückfrage.
- **Nur mit eigenen Skripten oder Home-Assistant-Automationen, die den Drucker ausschalten:** Ist der Zustand des Druckers unbekannt, lehnt die App ab. Schicke dann `anyway: true` mit, wenn du trotzdem ausschalten willst.

### Das ändert sich für dich
- **Ausschalten:** Die App schaltet nicht aus, solange eine Düse (auch die zweite oder dritte), das Bett, der Bauraum oder ein anderer Heizer über 50 °C liegt oder dorthin heizt. Fehlt ein Wert oder antwortet der Drucker nicht, schaltet sie nicht von selbst. Tippst du auf Ausschalten, nennt sie den Grund und fragt nach, auch in Telegram.
- **Heizwarnung:** Sie zählt jetzt auch zweite Düsen und weitere Heizer.
- **Abgebrochene Drucke:** Der letzte Fortschritt bleibt stehen, statt auf 0 % zu fallen, und die Restzeit verschwindet.
- **Waage:** Wiegst du eine neue Rolle, der deutlich Filament fehlt, gilt sie als angebrochen. Bei etwa 0 g fragt die App, ob die Rolle verbraucht ist.
- **Leerspulen:** Holst du eine verbrauchte Rolle zurück, nimmt die App ihre Spule wieder aus dem Bestand. Bisher zählte sie doppelt.
- **Import aus Spoolman:** Rollen ohne Hersteller kommen als „Unbekannt“ an. Bisher ließ die App sie weg.
- **Import:** Legt die App nichts an, nennt sie Dubletten und übersprungene Zeilen mit Grund.
- **Auf einen Blick:** Ausgeblendete Kacheln bleiben ausgeblendet, auch wenn du eine Funktion aus- und wieder einschaltest.
- **Papierkorb:** Holst du eine Rolle zurück, deren AMS-Fach inzwischen belegt ist, kommt sie ohne Fach wieder.
- **Wartung:** Bei Drucken und Tagen nimmt die App nur ganze Zahlen. „2.000“ las sie bisher als 2.

## 23.12.2026: Belege, Preise und Kalkulation

### Das musst du tun
- **Nichts.** Hast du schon einen Dollar-Betrag als Euro gespeichert, korrigiere ihn am Kaufbeleg oder beim Gerät.

### Das ändert sich für dich
- **Fremdwährung:** Steht ein Beleg oder eine Bestellmail in Dollar, Franken, Pfund, Złoty oder Kronen, trägt die App keinen Preis mehr in ein Euro-Feld ein. Sie nennt dir den Betrag, du rechnest ihn um. Der Hinweis bleibt stehen, auch wenn die App andere Felder ausfüllt.
- **Belege aus dem Ausland:** Auf französischen, italienischen und britischen Belegen liest die App „05/01“ jetzt als 5. Januar. Vorher las sie manchmal den 1. Mai.
- **Doppelt gebucht:** Hast du die Rechnungsnummer beim selben Händler schon gebucht, fragt die App vor dem zweiten Mal nach. Das gilt im Wareneingang und beim Kaufbeleg. Bei einem anderen Händler oder ohne Nummer fragt sie nicht.
- **Datum:** Jahreszahlen wie 3024 nimmt die App nicht mehr an. Erlaubt sind 1990 bis 30 Jahre in die Zukunft. Ein Kaufdatum darf höchstens morgen sein.
- **Preisprüfung:** Nennt ein Shop zuerst den Preis ab mehreren Stück, nimmt die App jetzt den Einzelpreis. Liefert ein Shop seine Seite nur tröpfchenweise, bricht sie nach einer Minute ab.
- **Kalkulation:** Die Zeilen der Tabelle ergeben auf den Cent die Summe darunter. Rundet die App den Stückpreis, steht die Differenz in einer eigenen Zeile.
- **Eigene Arbeit:** „1.500“ Stunden liest die App jetzt als anderthalb Stunden.
- **Gutschrift:** Der Satz über dem Grund hat nur noch einen Doppelpunkt.
- **Kunden-Auskunft:** Sie enthält jetzt auch „Für (Kunde)“, „Für wen“ und die Art der Übergabe.

## 23.12.2026: Gast-Daten, Anmeldung und Schalten enger gefasst

### Das musst du tun
- **Meist nichts.** Lässt du ein Skript oder einen KI-Assistenten Wünsche von Gästen beantworten oder annehmen, erledige das jetzt in der App.

### Das ändert sich für dich
- **API-Schlüssel und KI-Assistent:** Bei Wünschen von Gästen können sie nichts mehr entscheiden und nichts schreiben, was beim Gast ankommt. Dazu gehören Antwort, Rückfrage, Annehmen, Ablehnen, Wunschtermin und „Fertig bis“. Die Stufe des Projekts dürfen sie weiter ändern.
- **Nur ansehen und Lese-Schlüssel:** Sie bekommen den Link aus einem Gast-Wunsch nicht mehr über die Warteschlange zu sehen.
- **Anmeldung von außen ohne Zwei-Faktor:** Ein Versuch mit richtigem Passwort zählt jetzt wie ein Fehlversuch, und du findest ihn im Protokoll. Die Erklärung, was dir fehlt, siehst du weiter. Das gilt in der App und in der Gast-Pforte.
- **Werkstatt:** Das automatische Ausschalten nach Leerlauf und das direkte Schalten der Drucker-Steckdose lehnt die App jetzt ab, auch wenn jemand sie an der Oberfläche vorbei aufruft. In der App ändert sich für „Werkstatt“ nichts.
- **Einstellungen speichern:** Lehnt die App einen Wert ab, bleiben jetzt alle anderen Felder wie vorher. Bisher konnte ein Teil schon gespeichert sein, zum Beispiel beim Leerlauf, Drucker, Mailserver, bei Meldungen, KI, Sicherung, Konten und in der Warteschlange.
- **Gäste-Liste:** Meldet die Gast-Pforte eine Löschung, die die App ablehnt, bleibt der Gast in der Liste.

## 23.12.2026: Eine neue Installation fragt nur nach neuen Versionen

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Neue Installation:** Von selbst sucht die App nur nach neuen Versionen. Damit beginnt sie nach dem Einrichtungsassistenten, spätestens nach 24 Stunden.
- **Filament-Datenbank:** Die App lädt sie, sobald du Rollen anlegst oder darin suchst. Klappt das nicht, nennt sie dir den Grund, und du füllst die Felder selbst aus.
- **Bambu-Fehlertexte:** Die App holt sie, sobald du einen Bambu-Drucker angelegt hast.
- **Virenscanner:** Nach neuen Signaturen fragt die App, sobald sie Uploads prüfen muss.
- **Docker-Abbild:** Die Lizenzangabe nennt jetzt neben Layerholm auch die Liste der Pakete im Abbild.

## 23.12.2026: Anleitungen auf neuem Stand

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Handbuch, Einrichtung und Hilfe** erklären jetzt auch Drucker, die verbunden sind, aber keine Daten senden, Zeitraffer ohne Video, abgelehnte Meldungen und den Testmodus beim Zurückgehen auf eine ältere Version.
- **Neue Bilder:** Alle Bildschirmfotos zeigen den heutigen Stand, auch den Testmodus und das Update-Fenster.

## 23.12.2026: Testmodus und Sicherung, gelöschte Kunden und Gäste

### Das musst du tun
- **Nichts.** Hast du schon eine Sicherung aus der Testzeit zurückgespielt und steht ein Projekt fälschlich auf „unbezahlt“, setze den Haken „bezahlt“ neu.

### Das ändert sich für dich
- **Sicherung aus der Testzeit:** Spielst du sie nach „Richtig starten“ zurück, bleiben Zahlungen, Rechnungsnummern und bar bezahlte Projekte, wie sie sind. Bisher stand danach ein bezahltes Projekt als unbezahlt da, und die Einnahme fehlte in der Jahresliste.
- **„Richtig starten“:** Hast du während des Tests an einem Projekt mit Testkunde selbst Stufe, „bezahlt“ oder „abgeschlossen“ geändert, bleibt das jetzt. Bisher sprang es auf den Stand vor dem Test.
- **Testmodus nach dem Zurückspielen:** Er läuft nur weiter, wenn du gerade testest und noch keine echte Rechnung hast. Sonst löscht die App die Testdaten wie bei „Richtig starten“ und sagt dir das.
- **Kunde anonymisieren:** Die App entfernt jetzt auch seine gelöschten Projekte und Drucke aus dem Papierkorb. In Drucken und Aufträgen seiner Projekte ersetzt sie den Namen, im Protokoll und in wartenden Meldungen auch Mailadresse und Telefonnummer. Spielst du eine ältere Sicherung zurück, macht sie das noch einmal.
- **Gast löschen:** Hattest du vorher sein Projekt, seinen Druck oder seinen Wunsch gelöscht, räumt die App trotzdem alles auf. Bisher blieben Name, Notiz und Link bis zu 30 Tage im Papierkorb.
- **Von Hand angelegt:** Legst du selbst ein Projekt mit dem Namen eines Gasts an, bleibt es beim Löschen stehen. Die App verknüpft nichts nach Namen, und die Löschtexte sagen das jetzt.

## 23.12.2026: Windows-Setup: Gast-Pforte und Rückweg nach einem misslungenen Update

### Das musst du tun
- **Nur mit Gast-Pforte und Umlaut im Programmordner:** Führe das neue Setup einmal aus. Dann startet die Pforte.

### Das ändert sich für dich
- **Gast-Pforte:** Steht im Programmordner ein Umlaut, zum Beispiel „C:\Programme für mich“, legt das Setup jetzt den Schlüssel der Pforte an. Bisher blieb die Pforte aus.
- **Anderer Ordner beim Update:** Startet die neue Fassung nicht, läuft jetzt wieder deine bisherige aus ihrem alten Ordner. Bisher lief danach gar nichts mehr, und die Meldung sprach von einer Erstinstallation.
- **Update abgebrochen:** Hält ein Programm den Ordner offen, startet deine bisherige Fassung wieder richtig. Bisher lief der Dienst zwar an, durfte aber nicht in den Datenordner schreiben.

## 23.12.2026: Bei Störungen steht der Grund da

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Zeitraffer, Zustandszeile:** Unter *Einstellungen* siehst du beim Zeitraffer wieder, was er gerade macht, wie viel Platz er braucht und ob ffmpeg fehlt. Bisher blieb diese Zeile unsichtbar.
- **Zeitraffer:** Klappt ein Video nicht, behält die App die Bilder im Datenordner unter `timelapse`. Unter *Einstellungen* steht beim Zeitraffer, woran es lag und in welchem Ordner du sie findest. Ist der Datenträger voll, nennt die App auch das.
- **Kameras:** Lehnt die Zusatzkamera Benutzer oder Passwort ab, sagt die App das. Auch ein halb übertragenes oder unvollständiges Bild nennt sie auf Deutsch.
- **Netzwerk-Ziel:** Volle Freigabe, gesperrtes Konto, abgelaufenes Passwort, Schreibschutz oder ein Server, der nicht antwortet: Du liest den Grund auf Deutsch. Beim Ersetzen einer Datei bleibt die alte liegen, bis die neue vollständig da ist.
- **Etikettendrucker:** Bricht die Verbindung beim Senden ab, meldet die App keinen Erfolg mehr. Ob dem Drucker das Papier fehlt, kann sie über diese Verbindung nicht erkennen.
- **Raise3D:** Meldet der Drucker einen Fehler oder bricht seine Antwort ab, steht das so da.
- **Waage:** Sehr lange Namen von Hersteller, Material oder Farbe konnten die Antwort an die Waage sprengen. Dann stand auf dem Display „Antwort der App unlesbar“. Die App kürzt die Namen jetzt.
- **Virus in einem Gast-Upload:** Kommt dieselbe Meldung zweimal an, zählt die App sie einmal.
- **Update auf Klick:** Beendet jemand den Vorgang oder fährt den Rechner währenddessen herunter, steht danach „unterbrochen“ da. Bisher konnte das Fenster lange „läuft“ anzeigen.

## 23.12.2026: Eins bleibt Einzahl

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Zahlen und Wörter passen zusammen:** Bei einer einzigen Sache steht jetzt die Einzahl, also „1 Rolle“, „1 Druck“, „vor 1 Tag“ statt „1 Rollen“, „1 Drucke“, „vor 1 Tagen“. Das gilt in der App, in den Meldungen per Telegram und E-Mail, in Berichten und auf den Seiten der Gast-Pforte.
- **Zeitraffer am Handy:** Die Felder unter *Einstellungen* stehen auf schmalen Bildschirmen untereinander. Vorher brach „Videos behalten (Tage)“ um und verschob das Eingabefeld.

## 23.12.2026: Eine abgelehnte Meldung hält die anderen nicht mehr auf

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Webhooks und Benachrichtigungen:** Lehnt der Empfänger eine Meldung wegen ihres Inhalts ab, gehen die nächsten trotzdem raus. Die abgelehnte versucht die App noch viermal. Klappt keiner der Versuche, verwirft sie die Meldung. Das Protokoll nennt sie, die Webhook-Liste und die Statusseite zeigen einen Hinweis. Ein erfolgreicher Test entfernt ihn.
- **Gast-Pforte:** Zieht ein Gast einen Wunsch zurück, bevor die App ihn abgeholt hat, steht er jetzt als zurückgezogen in der Liste. Bisher erschien er als neuer Wunsch.
- **Gast-Pforte bei Störungen:** Bricht die Antwort der Pforte ab oder kommt statt ihrer eine Fehlerseite, nennt die App das auf Deutsch. Ein eingelöster Reset-Link steht nur einmal im Protokoll.
- **Dateien in der Gast-Pforte:** Hat deine App eine Datei abgeholt, liest der Gast „In der Werkstatt angekommen“. Bisher stand dort „Geprüft“, auch wenn keine Virenprüfung lief.
- **Virenprüfung unter Windows:** Bricht Microsoft Defender die Prüfung mit einem Fehler ab, bleibt die Datei erhalten und gilt als nicht geprüft. Bisher konnte die App sie dann als Virus löschen.
- **Webhook-Liste auf dem Handy:** Die Knöpfe stehen jetzt unter dem Text. Bisher las man den Text in einer Spalte, die wenige Buchstaben breit war.
- **Anmeldung, Adresse, Störung:** Lehnt der Empfänger die Anmeldung ab, kennt er die Adresse nicht oder ist er gestört, warten die Meldungen wie bisher. Nennt er eine Wartezeit, hält die App sie ein, höchstens eine Stunde. Dringende Meldungen gehen sofort raus.
- **Lange Meldungen:** Telegram bekommt sie in mehreren Teilen. Kann Telegram eine Formatierung nicht lesen, schickt die App den Text ohne sie. Nimmt ntfy einen langen Text nicht an, kommt er gekürzt an.

## 23.12.2026: Windows-Setup prüft den Ordner der Gast-Pforte wieder

### Das musst du tun
- **Nichts.** Die Prüfung läuft beim nächsten Setup mit.

### Das ändert sich für dich
- **Gast-Pforte unter Windows:** Liegt dort, wo der Ordner der Pforte hin soll, schon ein Link oder ein Ordner eines Benutzers ohne Adminrechte, räumt das Setup ihn jetzt weg und legt den Ordner neu an. Dieser Schritt brach bisher durch einen Tippfehler ab, ohne eine Meldung zu zeigen. Die Prüfung der Schlüssel- und Datenbankdateien darin lief.

## 23.12.2026: Längere Pausen bei Fehlern und Hinweis, wenn der Drucker schweigt

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Webhooks und Benachrichtigungen:** Lehnt ein Empfänger ab oder ist er nicht erreichbar, versucht die App es nach 1, 5 und 15 Minuten neu, danach jede Stunde. Klappt ein Versand, schickt sie die wartenden gleich hinterher, die älteste zuerst. Dringende Meldungen versucht sie sofort. Ins Protokoll schreibt sie den ersten Fehlschlag, einen neuen Grund und eine verworfene Meldung.
- **Bambu ohne Daten:** Nimmt der Drucker die Verbindung an und sendet drei Minuten lang nichts, zeigt die App „verbunden, aber keine Daten. Prüf die Seriennummer“. Befehle lehnt sie so lange ab und nennt den Grund. Sobald Daten kommen, verschwindet der Hinweis.
- **Bambu, zwei Befehle gleichzeitig:** Jeder Befehl bekommt jetzt seine eigene Antwort.

## 23.12.2026: Lange Gästetexte kommen vollständig an

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Wünsche aus der Gast-Pforte:** Notizen, Links und Nachrichten deiner Gäste kommen jetzt ganz in der App an, auch mit Zeilenumbrüchen. Bisher schnitt die App nach 200 Zeichen ab, lange Links führten dann ins Leere. Das gilt auch für die Datenschutz-Auskunft. Schon gekürzte Texte bleiben kurz, bis der Gast den Wunsch ändert.
- **Langer Werkstattname:** Ist dein Name oder deine Firma länger als 60 Zeichen, nimmt die Pforte jetzt trotzdem deine Einstellungen an. Bisher blieben dann auch Löschfristen, Impressum und Datenschutztext liegen. Die Pforte zeigt den Namen gekürzt.

## 23.12.2026: Klare Meldung, wenn ein Ordner nicht angelegt werden kann

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Start:** Liegt dort, wo die App oder die Gast-Pforte einen Ordner braucht, eine Datei, nennt die Meldung jetzt die Datei und sagt, was zu tun ist. Bisher brach der Start mit einer englischen Fehlermeldung ab.

## 23.12.2026: Preisprüfung ohne falsche Preise, Fristen auf den Tag genau

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Preis prüfen:** Passt ein Preis nicht sicher zu deinem Artikel, übernimmt die App ihn nicht mehr und nennt den Grund. Das betrifft gelöschte Varianten, fremde Währungen, Preisspannen, mehrdeutige Zahlen wie „1.234“, Preise von „Ähnliche Produkte“ und Links, die inzwischen auf die Startseite oder eine Suche umleiten. Du siehst deshalb öfter „kein Preis“ als vorher.
- **Alter Preis in der Einkaufsliste:** Schlägt die letzte Prüfung fehl, steht am alten Preis jetzt „⚠ letzte Prüfung fehlgeschlagen“.
- **Preissuche:** Mehrfachpackungen und 2,85-mm-Filament gelten nicht mehr als passender Treffer.
- **Lieferfristen:** Ein Liefertermin von heute heißt jetzt „heute fällig“. Bisher stand dort vormittags „noch 1 Tag“, und die Warnung für überfällige Aufträge kam einen Tag zu spät.
- **Liegende Rollen:** Die App zählt die Tage nach dem Kalender. Vorher fehlte vormittags ein Tag.
- **Einzahl:** In Meldungen und im Monatsbericht steht „1 Tag“, „1 Teil“ und „1 Druck“.

## 23.12.2026: Gründe auf Deutsch bei Bambu, Webhooks und Home Assistant

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Bambu, Druck starten:** Lehnt der Drucker den Start ab, sagt die App das und nennt den Grund. Die Datei bleibt auf dem Drucker. Dasselbe gilt für Pause, Weiter, Abbrechen und die AMS-Fächer.
- **Bambu, Druckdatei holen:** Kommt die Datei nur zum Teil an, verwirft die App sie und holt sie noch einmal. Dateinamen mit anderen als lateinischen Zeichen findet sie jetzt richtig; bisher konnte sie dabei eine fremde Datei greifen.
- **Bambu, Fehlermeldungen:** Falscher Zugangscode, volle Speicherkarte, abgebrochene Übertragung oder ein anderes Gerät unter der Adresse: Die App nennt den Grund auf Deutsch.
- **Bambu, leeres AMS-Fach:** Nimmst du eine Rolle heraus, merkt die App das jetzt und fragt nach. Bisher blieb das Fach in manchen Fällen belegt. Auch den externen Halter zeigt sie dann leer an.
- **Webhooks:** Ist deine Adresse gerade nicht erreichbar, wartet die Meldung und geht später raus, bis zu drei Tage lang, dringende vierzehn.
- **Home Assistant:** Die Messwerte bekommen wieder genau die Namen, die dir die App nennt, auch in neuen Versionen von Home Assistant. Der Verbindungstest meldet nur noch Erfolg, wenn unter der Adresse wirklich ein Home Assistant antwortet.
- **Gästeseite:** Die Kopfzeile hat jetzt dieselbe Farbe wie die App.

## 23.12.2026: Meldung bei Gelöschtem und gemerktes Restgewicht

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Schon gelöscht?** Änderst oder löschst du etwas, das es nicht mehr gibt, zum Beispiel weil jemand anderes schneller war, meldet die App jetzt „nicht gefunden“. Bisher meldete sie Erfolg.
- **Leere Rolle wiederherstellen:** Hattest du eine Rolle mit „Stimmt, leer“ bestätigt, sie später wieder geöffnet und erneut geleert? Die App merkt sich jetzt wieder Zustand und Restgewicht. Das gilt auch, wenn du alten Verbrauch importierst.
- **Testmodus beenden:** Das Protokoll nennt jetzt, wie viele Rechnungen, Korrekturen, Zahlungen, Mahnungen und Kunden die App gelöscht hat. Namen stehen dort nicht.

## 23.12.2026: Unkostenbeitrag kurz nach Mitternacht mit richtigem Datum

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Unkostenbeitrag:** Trägst du nachts zwischen 0 und 2 Uhr einen Beitrag ein, schlägt die App jetzt den neuen Tag vor. Bisher stand dort der Vortag.

## 23.12.2026: Verkaufen erst einmal testen

### Das musst du tun
- **Nichts.** Verkaufst du schon und hast eine Rechnung erstellt, bleibt alles wie bisher.

### Das ändert sich für dich
- **Erst testen:** Wählst du „Ich verkaufe“, fragt die App, ob du erst testen willst. Im Test probierst du Kunde, Angebot, Rechnung, Zahlung, Storno, Gutschrift und Mahnungen aus.
- **Alles ist als Test erkennbar:** Testnummern beginnen mit TEST-. Auf PDF und E-Rechnung steht „TEST, keine gültige Rechnung“. Mails gehen nur an deine eigene Adresse. Deine echten Nummern bleiben frei.
- **Richtig starten:** Der Knopf steht im Hinweis „Testmodus“. Die App zeigt vorher, was sie löscht, legt eine Sicherung an und löscht dann nur die Testdaten. Projekte, deine bisherigen Kunden und deine Einstellungen bleiben.
- **Nur vor der ersten echten Rechnung:** Danach ist der Schalter unter *Einstellungen › Rechnungen & Angebote* gesperrt. Nur Admins schalten ihn um.
- **Zurück auf eine ältere Version?** Die ältere Version kennt den Test nicht. Beende den Test vorher. Der Rückweg unter Linux löscht die Testdaten sonst selbst, Docker und Home Assistant nicht.

## 23.12.2026: „Wiederherstellen“ bringt das Restgewicht zurück

### Das musst du tun
- **Nichts.** Rollen, die du schon früher auf „leer“ gesetzt hast, bleiben ohne gemerktes Gewicht.

### Das ändert sich für dich
- **Rolle wiederherstellen:** Du hast eine Rolle im Druckformular, mit der Sammelaktion oder an der Mehrfarb-Einheit auf „leer“ gesetzt und holst sie zurück? Sie bekommt jetzt Zustand und Restgewicht von vor dem Ausbuchen. Bisher galt das nur nach der Inventur.

## 23.12.2026: Hinweiszeichen im Nachtstil besser lesbar

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Stil Nacht:** Auf der Seite Status konntest du das Zeichen für Hinweise bei dunkler Darstellung schlecht lesen. Jetzt hat es mehr Kontrast.

## 23.12.2026: Statuslicht und Webhooks sagen, was nicht ging

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Statuslicht:** Antwortet unter der Adresse etwas anderes als die Lampe (etwa dein Router), steht das jetzt da, statt als angezeigt zu gelten. Auch „nicht erreichbar“ steht auf Deutsch da.
- **Webhooks:** Der Status nennt jetzt, ob der Empfänger nicht erreichbar ist, eine Anmeldung verlangt, die Adresse nicht kennt oder weiterleitet.

## 23.12.2026: Shelly Cloud sagt, woran der Abruf scheitert

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Verständliche Fehler:** Beim Testen und Übernehmen alter Verbrauchsdaten aus der Shelly Cloud steht jetzt auf Deutsch da, ob der Server nicht antwortet, der Schlüssel nicht stimmt, die Verbindung abbricht oder die Antwort keine Daten enthält.

## 23.12.2026: Update-Prüfung und Spoolman-Import sagen den Grund auf Deutsch

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- Ist GitHub oder Spoolman nicht erreichbar, zu langsam oder antwortet etwas anderes (etwa eine Anmeldeseite), steht das jetzt in Worten da.

## 23.12.2026: KI mit Claude läuft wieder mit dem voreingestellten Modell

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Claude:** Layerholm schickt die Einstellung für die Zufälligkeit der Antworten nicht mehr mit. Anthropic sieht sie bei neuen Modellen nicht mehr vor, auch nicht beim voreingestellten.
- **Platz zum Nachdenken:** Neuere Claude-Modelle denken vor der Antwort nach, und das zählt zur erlaubten Länge. Layerholm gibt ihnen jetzt mehr Platz.
- **Abgeschnittene Antworten:** Passt die Antwort der KI (Claude, OpenAI oder Ollama) nicht in die erlaubte Länge, übernimmt Layerholm keine halben Daten, sondern sagt das. Eine abgeschnittene Antwort im Chat ist als solche gekennzeichnet.
- **Weitere Modelle:** Claude-Modelle und OpenAI-Modelle, die eine der alten Einstellungen ablehnen, bekommen die Anfrage jetzt in der passenden Form.
- **Leere oder abgelehnte Antworten:** Antwortet die KI ohne Inhalt oder lehnt sie ab, steht das als Fehler da.

## 23.12.2026: Klipper-Drucker: klare Meldung, wenn Klipper fehlt

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Klipper nicht verbunden:** Läuft Moonraker, aber Klipper nicht, steht beim Drucker jetzt genau das statt „HTTP 503“.

## 23.12.2026: Steckdosen sagen, woran es liegt

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Verständliche Fehler:** Shelly, Tasmota, FRITZ!DECT und Home Assistant melden jetzt auf Deutsch, ob das Gerät nicht antwortet, ein Passwort verlangt oder etwas Unlesbares schickt.
- **FRITZ!Box:** Die Anmeldung klappt jetzt auch auf älteren Boxen mit Zeichen wie € im Passwort. Antwortet die Box statt mit einer Zahl mit etwas anderem, zeichnet die App keinen falschen Verbrauch mehr auf.

## 23.12.2026: Meldungen aufs Handy sagen, was schiefging

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Verständliche Fehler:** Erreicht die App Telegram oder ntfy nicht, lehnt der Dienst ab oder antwortet er unbrauchbar, steht der Grund jetzt auf Deutsch dabei, etwa „Der Bot-Token ist falsch“.
- **ntfy:** Kommt statt der Antwort von ntfy eine fremde Seite zurück, etwa die Anmeldeseite eines WLANs, gilt die Meldung nicht mehr als zugestellt. Die App versucht es erneut.
- **Jeder Weg für sich:** Telegram oder ntfy, die Telegram-Gruppe und die zusätzliche E-Mail laufen jetzt getrennt. Scheitert einer, bekommen die anderen die Meldung trotzdem. Nur der gescheiterte Weg bekommt sie später noch einmal. Vorher blieb die E-Mail liegen, solange Telegram oder ntfy streikte, und eine gescheiterte Gruppen- oder E-Mail-Nachricht war weg.
- **Fehler je Weg:** *Mehr › Status* nennt den letzten Fehler jedes Wegs einzeln.

## 23.12.2026: Zurück zur alten Fassung mit Gast-Pforte

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Rückweg der Gast-Pforte:** Wurde der Schlüssel zwischen App und Pforte nach einem Update neu angelegt, startete die ältere Pforte nach `install.sh --rollback` nicht. Jetzt trägt der Rückweg den Schlüssel auch so ein, wie die ältere Fassung ihn liest.
- **Docker:** Die Anleitung zum Rückweg nennt jetzt auch den Befehl für eine Pforte im eigenen Container. Der bisherige Befehl tat dort nichts.

## 23.12.2026: Zahlen am Handy bleiben ganz

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Freier Speicher der Bibliothek:** Am Handy brach die Angabe mitten in der Zahl um. Jetzt bricht nur noch der lange Ordnerpfad um. Dasselbe gilt für den Hinweis bei Dateien aus verknüpften Ordnern.

## 23.12.2026: Updates auf Klick (Linux und Proxmox)

### Das musst du tun
- **Nichts.** Die neue Funktion ist aus. Willst du sie nutzen, richte einmal den Update-Helfer ein (siehe unten).

### Das ändert sich für dich
- **Jetzt installieren** kann die neue Version unter Linux und Proxmox selbst einspielen. Dafür führst du die Installation einmal mit `WITH_UPDATE_HELPER=1` aus und schaltest *Einstellungen › Funktionen › Updates auf Klick einspielen* ein. Den fertigen Befehl zeigt dir die App.
- **Vorher fragt die App nach** und sichert die Datenbank. Danach siehst du den Fortschritt, am Ende die neue Version oder den Grund, warum es nicht geklappt hat.
- **Nur signierte Pakete.** Bis das Projekt seinen Signaturschlüssel angelegt hat, zeigt die App nur den Befehl.
- **Geprüft** haben wir das in einem Proxmox-Container mit Debian 12. Auf einem Raspberry Pi und mit einem echten Release von GitHub lief es noch nicht.
- Docker, Home Assistant und Windows aktualisierst du wie bisher.

### Für Entwickler
- Neu: `layerholm/helper/` (Skript, Dienste, öffentliche Schlüssel), `lib/core/update-helper.js`, `tools/release-key.mjs`, `tools/release-sign.mjs`.
- `install.sh`: `WITH_UPDATE_HELPER=1`, `--remove-update-helper`, Rückfrage vor dem Anhalten (`LAYERHOLM_BEFORE_STOP`), `chmod` auf den Druckordner folgt keiner Verknüpfung mehr.
- Wege `GET|POST /api/update/install`, `POST /api/update/seen`, `GET /health/update-ready` (nur für den Helfer).

## 23.12.2026: Fehler behoben, die beim Schreiben des Handbuchs auffielen

### Das musst du tun
- **Unterorte prüfen:** Ein Unterort eines trockenen Orts zählt jetzt auch als trocken. Steht einer nicht trocken, nimm bei ihm den Haken heraus.
- **Gast-Pforte:** Die neue Auswahl „Wofür brauchst du es?“ und der Wunschtermin erscheinen nach dem Update der Pforte.

### Das ändert sich für dich
- **Meldungen nach außen** zu neuen Wünschen und zum Notfall-Knopf nennen keine Namen und keine Texte mehr. Einzelheiten siehst du in der App.
- **Meldungen**, die beim Senden scheitern, versucht die App später noch einmal. Beendet sich die App mitten im Senden, holt sie Meldungen, die du nur einmal bekommst, beim nächsten Start nach.
- **„1.000“** bedeutet in Feldern für Gramm, Stück, Meter und Geld jetzt tausend.
- **Wunschtermin in der Gast-Pforte:** Mit der Funktion *Termine am Druckwunsch* geben Gäste freiwillig an, bis wann sie es gern hätten. Sie sehen den Tag auch in den Einzelheiten.
- **Gast löschen:** Wartende Meldungen mit dem Namen des Gasts entfernt die App jetzt auch.
- **Gramm und Stück:** Aus „12,345“ machte die App bisher 12345 g. Auch ein gespeicherter Wert mit drei Nachkommastellen konnte beim Speichern so verrutschen. Beides ist behoben.
- **Import:** Aus Spoolman, Bambuddy und Excel liest die App Kommazahlen richtig. Bisher wurden aus 812,345 g leicht 812345 g.
- **Wartung:** „1.000“ Stunden oder kg liest die App als tausend.
- **Ansicht für dieses Gerät** erreicht jetzt jedes Konto.
- **Bot:** `/drucker` zeigt alle aktiven Drucker.
- **Verlauf:** Beim Ändern gelten dieselben Grenzen wie beim Erfassen. „Verkauf“ als Zweck erscheint nur mit *Ich verkaufe*.
- **Einkauf:** Bei einem Set stimmt der Kilopreis, und „wieder lieferbar“ zählt jeden Shop-Link.
- **Sendungen:** Eine Nummer mit 12 Ziffern gibt die App nicht mehr als DHL aus.
- **Farbmuster:** Die NFC-Mulde ist 26 × 26 mm groß, der Aufkleber liegt flach.
- **Außerdem:** „Was kostet das?“ im Kostenrechner, „Letzter Aussetzer“ beim Zeitraffer, KI-Einstellungen auch ohne Bestellmails, Temperatur im Trockenprotokoll des AMS, Meldung beim Ändern eines Kleinteils unter Mindestbestand.
- **Wandanzeige:** Das Kamerabild erscheint sofort, sobald es geladen ist. Bisher kam es bis zu zehn Sekunden später.
- **Texte** zu Ruhezeit, Beispieldaten, Import, Druckarchiv und der Rolle *Nur ansehen* sagen, was die App tut.

### Für Entwickler
- Datenbank: `locations.is_dry` kennt jetzt -1 (ausdrücklich nicht trocken), neue Spalte `shopping.shop2_prev_available`, wartende Meldungen tragen ihren Einmal-Schlüssel im Text der Warteschlange.
- Leitung zur Pforte: `features_set` trägt das neue Feld `dates`, ohne neue Protokollfassung. Die Pforte nimmt Wunschtermine höchstens ein Jahr im Voraus an (vorher drei).

## 23.12.2026: Steckdosen ohne Strommessung

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Steckdosen, die keinen Strom messen,** kannst du jetzt eintragen, zuordnen und schalten: jede aus Home Assistant, egal von welchem Hersteller, dazu Shelly und Tasmota. Statt Watt steht „misst nicht“.
- **Auswahl aus Home Assistant:** Ein neuer Abschnitt *Nur schalten, ohne Messung* zeigt die Schalter ohne Leistungssensor, mit Suche.
- **Ohne Messung** gibt es keinen Stromverlauf und keinen Strom je Druck oder beim Trocknen. Die Druckkosten rechnen mit der Watt-Angabe des Druckers.
- **Neuer Name:** Die Funktion *Strommessung (Shelly)* heißt jetzt *Steckdosen und Strommessung*.
- **Ausgefallene Messung:** Misst eine Dose nach früheren Werten nicht mehr, meldet die App einen Fehler, auch nach einem Neustart. Hast du sie gegen ein Modell ohne Messung getauscht, entferne den Eintrag, speichere und trag ihn neu ein.
- **Speicherplatz aufräumen:** Die Knöpfe *Angezeigte wählen* und *Keine* sind jetzt ausgegraut, wenn sie nichts ändern würden, etwa wenn nur behaltene Sicherungen in der Liste stehen.
- **Von selbst ausschalten** tut die App so eine Dose nur, wenn der Drucker seinen Zustand und die Düsentemperatur meldet. Notfall-Knopf und Rauchmelder schalten sie auch ab.
- **Ungeprüft an echten Geräten:** Das lief bisher nur mit nachgebauten Steckdosen.

### Für Entwickler
- `w` and `wh` of an outlet are `null` without measurement, never 0. A measuring sensor that is unavailable stays an error.
- The Home Assistant dialog moved to `public/settings-hapick.js`. Tests: `tests/unit/power-unmeasured.test.mjs`, `tests/power-unmeasured-edge-test.mjs`.

## 23.12.2026: Fenster bei neuen Versionen

### Das musst du tun
- **Nichts.** Willst du nicht, dass Layerholm bei GitHub nachfragt, schalte die Suche unter *Mehr › Status › Updates* mit *Suche ausschalten* ab.

### Das ändert sich für dich
- **Die Suche nach neuen Versionen ist jetzt ab Werk an**, auch nach einem Update, wenn du sie nie selbst ein- oder ausgeschaltet hast. Hattest du sie ausgeschaltet, bleibt sie aus.
- **Zweimal am Tag** fragt Layerholm bei GitHub nach. GitHub sieht dabei deine Internet-Adresse und dass Layerholm fragt.
- **Fenster „Update verfügbar“** für Admins: Du siehst die neue Version und die wichtigsten Neuerungen. Du wählst *Jetzt installieren*, *Später* oder *Diese Version überspringen*.
- **Jetzt installieren** zeigt den Weg für deine Installation, mit Befehl zum Kopieren oder Verweis. Von selbst installiert Layerholm nichts. Diese Anleitungen haben wir noch nicht auf echten Installationen geprüft.
- **Läuft ein Druck**, rät dir die App, mit dem Update zu warten.
- **Jetzt prüfen** unter *Mehr › Status › Updates* fragt sofort nach.

### Für Entwickler
- Neue Module `lib/core/update-release.js`, `lib/core/update-prompt.js` und `public/update-prompt.js`, Wege `GET /api/update` und `POST /api/update/check|later|skip` (nur Admins).
- `layerholm/VERSION` nennt Datum und Nummer des Release (`tools/version-text.mjs`). Vor dem Paketbau `LAYERHOLM_RELEASE=vJJJJ.M.T` setzen oder den Stand taggen.
- Der Docker-Ablauf gibt einem zweiten Release des Tages (`-2`) auch `latest`.
- Die Form der Release-Texte steht in `docs/operations-and-packages.md`, Abschnitt 10.

## 23.12.2026: Gäste sperren ohne Verbindung zur Pforte

### Das musst du tun
- **Meist nichts.** Hast du `PRINTFILES_PRIVATE=1` (im Add-on *Druckordner privat*) ohne Gast-Pforte eingeschaltet, sperrt die Einstellung unter Docker und im Add-on jetzt auch `Drucke` und `Bibliothek`. Samba und der HA-Share schreiben dort nicht mehr hinein. Brauchst du das, schalte die Einstellung aus.

### Das ändert sich für dich
- **Sperren und Löschen ohne Pforte.** Antwortet die Pforte nicht, bietet die Seite *Gäste* jetzt beides an. Bisher stand dort nur *Löschen*. Die App holt die Sperre nach und zeigt das beim Gast an.
- **Sperre zurücknehmen.** Hat die App die Sperre noch nicht zu senden versucht, gibst du den Gast sofort wieder frei.
- **Vorgemerkte Sperren bleiben.** Lehnt die Pforte eine Freigabe oder Löschung ab, wartet die Sperre weiter. Bisher ging sie dabei verloren.
- **Prüfung der Trennung.** Liegt noch kein Ergebnis vor, sagt die Seite *Gäste* jetzt je nach System, ob und wann Layerholm prüft.
- **Richtige Wege.** Meldungen der Installation und der App nennen jetzt die heutigen Menüs und Kapitel. In der Hilfe stimmen die Namen von Reiter und Knopf und die Maße der Clip-Flächen.
- **Proxmox:** `proxmox-install.sh` gibt jetzt auch `NO_SAMBA`, `SMB_FORCE`, `NO_CLAMAV`, `NO_OCR`, `WITH_GATEWAY` und `NO_GATEWAY` an die Installation weiter.
- **Anleitung zur Installation:** Die Kapitel tragen kein Datum mehr. Alles zum Umstieg von älteren Fassungen steht am Ende.
- **Links in den Paketen** führen jetzt zu Dateien, die es dort gibt, oder ins Projekt auf GitHub.

### Für Entwickler
- Die App zählt `attempts` in `gateway_block_pending` vor dem Senden. 0 heißt: nie gesendet. `GET /api/gateway/guests` meldet zusätzlich `block_unsent`, der Status `delete_queued`. Die Leitung zur Pforte und die Datenbank bleiben gleich.
- Neue Tests halten Menüwege aus Skripten und Texten gegen die Menünamen (`menu-paths`), die Links im gepackten Paket (`package-links`) und die Schalter des Proxmox-Installers (`proxmox-switches`).
- Der Workflow für das Docker-Abbild ruft `package-contents.mjs` mit `main` auf.

## 23.12.2026: Zwei Kacheln wieder unter „Mehr“, Einkaufszettel ohne „0,00 €“

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **„Ich verkaufe“:** Unter *Mehr* findest du wieder die Kacheln *Auf einen Blick* und *Unkostenbeiträge*. Bisher fehlten sie dort.
- **Einkaufszettel:** Hat ein Posten noch keinen Preis, steht bei der Summe nicht mehr „0,00 €“, sondern „noch unbekannt“. Darunter liest du, was er nach deinem letzten Kauf etwa kosten würde.
- **Beim Posten:** Aus „günstigster“ wurde „günstigster Kauf“. Gemeint ist der niedrigste Preis, den du je bezahlt hast, kein heutiges Angebot.

### Für Entwickler
- Ein Test prüft, dass jede Seite in jeder Nutzungsart und Rolle über die Navigation erreichbar ist (`tests/unit/navigation-reach.test.mjs`).
- `helpIssueUrl` in `public/help.js` war ungenutzt und ist weg.

## 23.12.2026: Handbuch, Anleitungen und Hilfe auf dem heutigen Stand

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Handbuch, Anleitungen und Hilfe** beschreiben die App jetzt so, wie sie heute ist. Neu sind zum Beispiel die AMS-Ansicht nach Düse, die Proben mit 50 g und die Frage, ob eine Probe auf einer Leerspule liegt.
- **PC-Bilder im Handbuch** zeigen jetzt nur den Bereich, um den es geht. Du kannst sie besser lesen.
- **Neue Bilder** in den Heften und ein Lötplan für die Waage, den du Schritt für Schritt abarbeiten kannst.
- **Die Vorstellung als PDF** ist wieder in Ordnung: Die Handy-Bilder sitzen neben dem Text und laufen nicht mehr über die Seite.
- **Kleine Korrekturen:** Der Hinweis unter „Problem melden“ sagt jetzt, dass du einen Text kopierst. Ein Link in der Hilfe führt wieder zum Lager.

### Für Entwickler
- `tools/pdf-browser.mjs` startet den Browser für die Hefte und beendet ihn auch nach Fehler und Abbruch. Test: `tests/unit/pdf-browser.test.mjs`.
- `booklets/soldering-plan.html` ist die Quelle von `scale/soldering-plan.pdf`.
- Ein Test prüft, dass jede Layout-Klasse der Heft-Quellen in der Vorlage steht.
- Die Tests prüfen jetzt auch die Adressen in der Hilfe und die HTML-Bildverweise der Markdown-Dateien.

## 23.12.2026: Englische Namen im Programm

### Das musst du tun
- **Nichts.** Beim ersten Start legt Layerholm eine Sicherung an und schreibt dann die Gründe im Verlauf der Leerspulen und Kleinteile um.

### Das ändert sich für dich
- **Gleiche Oberfläche.** Gemerkte Filter, deine Etiketten-Einstellungen und alte Links zur Sicherung funktionieren weiter.
- **Neue Anmeldeadresse für Gäste.** Neue Einladungen nennen `/guest` statt `/gast`. Alte Lesezeichen und Links funktionieren weiter.
- **Du bleibst angemeldet.** Deine API-Schlüssel mit `ds_` gelten weiter, neue beginnen mit `lh_`. Gemerkte Einstellungen im Browser übernimmt die App.
- **Zurück zur vorigen Fassung:** Dort gelten Schlüssel mit `lh_` nicht, und hast du dich erst mit dieser Fassung angemeldet, meldest du dich neu an. Die Fotos fertiger Drucke bekommen ihre alten Dateinamen, so kannst du sie dort sehen und löschen. Unter Docker führst du dafür den Befehl aus INSTALLATION.md, Kapitel 6 bei jedem Rückweg aus.
- **Langsame Rechner:** Die Installation prüft die Gast-Pforte jetzt mindestens einmal. Bisher konnte die Wartezeit vorher ablaufen, und das Skript meldete einen Fehler.
- **Englische Ordnernamen beim Update.** Neben dem Programmordner heißen die Ordner der vorigen Fassung jetzt zum Beispiel `layerholm.previous` statt `layerholm.vorige`, unter Windows `app.old` statt `app.alt`. Update und Rückweg finden die alten Namen selbst.

### Für Entwickler
- Datenbankschritt 22: `empty_spool_log.reason` und `parts_log.reason` halten englische Kennungen. Der Rückweg schreibt die alten Wörter zurück.
- Kürzel wie `vk`, `kal`, `rb`, `wk`, `gp` und `ust` heißen ausgeschrieben, etwa `sales`, `calendar`, `ledger`. Alte Schlüssel im Browser-Speicher stehen in `public/legacy/old-names.js`.
- Das Sitzungs-Cookie heißt `layerholm_session`, die Köpfe des Service Workers `x-layerholm-offline` und `x-layerholm-cached-at`. Die alten Namen stehen in `legacy/`-Ordnern.
- `tests/unit/comment-names-legacy.test.mjs` meldet Kommentare und Doku, die Bezeichner oder `/sync/`-Wege nennen, die es im Code nicht gibt.

## 22.12.2026: Proben-Rollen mit 50 g

### Das musst du tun
- **Nichts.** Beim ersten Start legt Layerholm ein neues Feld in der Datenbank an.

### Das ändert sich für dich
- **50 g wählbar.** Beim Anlegen einer Rolle und im Leerspulen-Lager gibt es jetzt 50 g, zum Beispiel für die Proben von Filament Unger.
- **Kleine Gewichte in Gramm.** Unter 1 kg zeigt die App Gramm, etwa „50 g“ statt „0,1 kg“: in Lager, Auswertung, Druckstatistik, Rückblicken, Abzeichen und bei den Leerspulen.
- **Minuszeichen überall gleich.** Negative Beträge stehen in Oberfläche, PDFs und Mails mit „−“, auch in den Kacheln. CSV, XML und E-Rechnung behalten den Bindestrich.
- **Leerspulen-Frage bei Proben:** Auf langsamen Geräten übersprang die App die Frage nach dem Anbrechen manchmal. Jetzt bleibt sie stehen, bis du antwortest.
- **Import-Vorschau:** Neue Rollen heißen dort jetzt „neue Rolle“ statt „new“.
- **Proben haben keine Spule.** Die Waage zeigt bei ihnen direkt das Filament, und beim Aufbrauchen kommt keine Leerspule ins Lager.
- **Auf eine leere Spule gewickelt?** Brichst du eine Probe an oder legst sie in die Mehrfarb-Einheit, fragt die App danach. Sagst du Ja, nimmt sie eine Spule aus dem Leerspulen-Lager und rechnet deren Gewicht ab. Ist die Probe leer, kommt die Spule zurück. Die Antwort kannst du in der Rollenkarte ändern.
- **„Fast leer“ bei kleinen Rollen.** Die Meldung kommt erst, wenn höchstens ein Viertel der Rolle übrig ist. Bei 50 g sind das 12 g.
- **Etikett-Foto** erkennt jetzt auch 50 g.
- **Rollenfotos** bleiben erhalten, wenn du einen Eingang zurück in den Zulauf schiebst und später wieder buchst.
- **Papierkorb:** Löschst oder ersetzt du das Foto einer zurückgeholten Rolle, kommt das alte nicht mehr wieder.
- **Waage:** Firmware 2.8 startet an der echten Waage und zeigt leer etwa 0 g. Das Wiegen dort ist noch nicht geprüft.
- **Lange Namen und Pfade** brechen jetzt um. Bisher ließ sich eine Seite am Handy zur Seite schieben, zum Beispiel die Modell-Bibliothek bei einem langen Datenordner. Normale Wörter bleiben dabei ganz. Im Monatskalender am Handy kürzt die App lange Namen mit „…“.
- **Zusätzliche E-Mail leichter einschalten.** Nutzt du ntfy oder Telegram und hast einen Mailserver eingerichtet, bietet die App unter *Einstellungen › Benachrichtigungen* an, die Meldungen auch per E-Mail zu schicken. Geht so eine Mail nicht raus, steht der Grund an derselben Stelle.

### Für Entwickler
- Neues Feld `spools.reel_id` (leer: noch nicht gefragt, 0: keine Spule, sonst `empty_spools.id`). Eine ältere Version übergeht das Feld, der Rückweg braucht keinen eigenen Schritt.
- Als Probe gilt `0 < weight_g ≤ 50`. Das Häkchen „Probe“ (`is_sample`) bleibt davon unabhängig.
- Tests: `tests/spool-samples-test.mjs`, `tests/spool-samples-edge-test.mjs`, `tests/unit/low-limit.test.mjs`.

## 22.12.2026: Kein „Interner Fehler“ mehr, wenn ein Ordner fehlt

### Das musst du tun
- **Nichts.**

### Das ändert sich für dich
- **Fehlende Ordner kommen zurück.** Wenn du den Ordner für Druckdateien, Sicherungen oder die Warteschlange löschst oder umbenennst, legt Layerholm ihn neu an. Vorher meldeten manche Seiten „Interner Fehler“. Die Dateien aus dem alten Ordner holt das nicht zurück.
- **Gleiche Dateinamen.** Du kannst mehrere Dateien mit demselben Namen gleichzeitig hochladen. Jede behält ihren Inhalt.
- **Meine Daten (Gast-Seite):** Die Angaben zu Fotos sind jetzt deutsch beschriftet.
- **Storno und Gutschrift:** Ist nichts zu erstatten, zeigt der Beleg kein Feld mehr für eine Rückzahlung.
- **Passender Platz:** Die Vorschläge unter *Lagerort* (Wareneingang und AMS) setzen den Ort wieder. Vorher bewirkte ein Klick nichts.
- **Gäste sind auch Kunden:** Der Schalter unter *Einstellungen › Drucken für andere* schaltet wieder. Vorher bewirkte ein Klick nichts.

### Für Entwickler
- Neue Tests: `tests/missing-folder-test.mjs`, `tests/unit/guest-data-labels.test.mjs`, `tests/click-effects-edge-test.mjs`, `tests/refund-click-edge-test.mjs`, `tests/every-button-edge-test.mjs`, `tests/every-button-lists-edge-test.mjs`, `tests/unit/markup-readers.test.mjs`, `tests/unit/value-contracts.test.mjs`, `tests/value-flows-test.mjs`, `tests/unit/notify-types.test.mjs`, `tests/api-fields-edge-test.mjs`, `tests/scale-answer-fields-test.mjs`, `tests/every-button-*-edge-test.mjs`.

## 22.12.2026: „Mit Waage wiegen“ klappt auch ohne Chip

### Das musst du tun
- **Firmware 2.8 auf die Waage spielen**, wenn du Rollen ohne Chip oder Deckel wiegen willst. Die Firmware ist das Programm der Waage. Die Anleitung findest du unter *Mehr › Waage selbst bauen*. Mit der alten Firmware läuft alles andere weiter wie bisher.

### Das ändert sich für dich
- **Rollen ohne Chip.** Die Waage erfährt jetzt, dass du „Mit Waage wiegen“ gestartet hast, und schickt das Gewicht. Vorher kam ohne Chip nie ein Ergebnis an. Das geht auch, wenn die Rolle schon auf der Waage liegt. Die erweiterte Waage (Stufe 2) brauchst du dafür nicht.
- **Klarere Anleitung im Fenster.** Das Fenster sagt, was du tun musst, auch mit älterer Firmware. Die Zeit, die dort herunterläuft, ist nur eine Frist.
- **An echter Waage ungeprüft.** Wir haben das bisher nur mit einer nachgebildeten Waage getestet.

### Für Entwickler
- `POST /api/scale/pending` antwortet mit `{ wait, rest }`. `rest` ist `{ nr }`, solange der Auftrag der fragenden Waage (Feld `scale`, sonst „Waage“) wartet oder ein Ergebnis zeigt, sonst `null`. `nr` ist je Auftrag neu (Einstellung `scale_job_nr`) und hat nichts mit `result.nr` zu tun.
- Der Weg antwortet mit 200, wenn die Stufe 2 oder `scale_rest` an ist. `wait` ist ohne Lager-Wiegen `null`. Schlüsselprüfung, Drosselung und Funktionsschalter bleiben gleich. Firmware 2.7 liest nur `wait`.
- Fragt eine Waage und die App kennt noch keine, gilt sie als eingerichtet.
- Test mit nachgebildeter Firmware gegen den echten Server: `tests/scale-rest-firmware-test.mjs`.

## 22.12.2026: Alle englischen Namen in einer Fassung

### Das musst du tun
- **Nichts.** Beim ersten Start stellt Layerholm die Datenbank selbst um. Die Sicherung vor dem Update bleibt dein Rückweg.

### Das ändert sich für dich
- **Knöpfe gehen wieder.** Sperren, Freigeben und die Fristen in der Gästeverwaltung, Klicks auf Belege bei den Rechnungen und der Hinweis beim Abholen hatten durch frühere Umbenennungen keine Wirkung.
- **Storno und Gutschrift:** Das Feld für die Erstattung ist wieder vorausgefüllt. Bisher blieb es leer, und das Buchen brach mit „Betrag angeben“ ab.
- **Offene Gast-Seiten funktionieren weiter.** Hat ein Gast die Seite noch vom 17.12.2026 offen, zeigt sie alles richtig an.
- **Home Assistant:** Der Sensor „Speicher frei“ nennt den Füllstand jetzt mit den Wörtern `ok`, `low` und `full` (Attribut `level`). Das bisherige Attribut `stufe` mit `ok`, `knapp` und `voll` bleibt. Deine Automationen laufen weiter.
- **Deckel-Etiketten und Reparaturen.** Beim Etikettendruck für Deckel erscheinen die Felder zur gewählten Art wieder. Im Fenster „Reparatur bearbeiten“ kommt deine Auswahl wieder an.
- **Zurück zur vorigen Fassung.** Der Rückweg benennt jetzt auch den Schriften-Ordner im Datenordner und die Vorschaubilder der Bibliothek zurück. Bisher fand die vorige Fassung beides nicht.
- **Deine Ansicht bleibt.** Filter im Lager und bei den Drucken und die Wahl Handy, Tablet oder PC übernimmt Layerholm.

### Für Entwickler
- Links, die der Server in Meldungen und Statuszeilen schreibt, führen auf die neuen Seitennamen. Neue Zeitraffer und Druckfotos beginnen mit `print-`, die Speicherwache räumt alte Dateien weiter auf. `labels/item.svg` nimmt die alten Wörter in `kind` weiter an.
- **Schritte:** 14 (Paket 2), 15 (Paket 3), 16 (Paket 4), 17 (Paket 5), 18 (Paket 6), 19 (Stil, Druckergrafik, Quelle im Trockenprotokoll, Art im Löschprotokoll, Paketdienst); Der Farb-Export als JSON nennt die Felder `manufacturer`, `material`, `color`. `wish_messages.art` → `kind` läuft nur in Schritt 14, das Belegarchiv (`belegarchiv` → `receipt_archive`) nur in Schritt 16. Test: `tests/unit/names-renamed-once-legacy.test.mjs`.
- **Speicherstufe** `knapp`/`voll` → `low`/`full` im Programm (nicht gespeichert, Alias `legacyValue('storageLevel')` im Browser).
- **Schritt 20** (nach Schritt 19): Gründe im Bestandsverlauf in englischen Wörtern. Weitere Namen dieser Runde: Ordner `schriften` → `fonts`, `vorschau.png` → `preview.png`, Dokumente `DRITTANBIETER.md` → `THIRD-PARTY.md` und `LIZENZEN.md` → `LICENSES.md`.
- **Schritt 21:** Art einer Mailvorlage für alle Belege `alle` → `all` (Rückweg getestet). `NAMES_VERSION` 21.
- **Anfragen und Antworten, alt → neu:** `?alle=1` → `?all=1` (Startseiten, Löschprotokoll), `full=alle` → `full=all`, `#invoices?lesen=1` → `?read=1`, `#repairs?fall=` → `?case=`. Die alten Adressen gelten weiter. Die Einkaufsliste liefert `signal` und daneben `ampel`, das Rechnungsbuch `counts.all` und daneben `counts.alle`, damit ein offener alter Tab richtig anzeigt.
- **Im Browser gespeichert:** `stockStatus` `da`/`alle` → `present`/`all`, `printsUi` `alle` → `all`, `deviceView` (Gerätewahl) `handy` → `phone`. Alte Werte werden gelesen.
- **Dateien:** Zwischendateien der Sicherung heißen `.night-`, `.complete-`, `.migration-`, `.restore-`. Liegengebliebene mit alten Namen räumt die App weiter auf. In `https-setup.sh` heißt der Anbieter `umweg` jetzt `owndomain`.
- Sichtbare deutsche Wörter stehen je Wort und Datei in `tools/german-visible.tsv`.
- **Leser und Erzeuger zusammen geprüft:** `tests/unit/server-links-reader-legacy.test.mjs` (jede Adresse, die der Server schreibt, führt zu einer Seite und einem Feld), `tests/unit/values-producer-reader-legacy.test.mjs` (Druckergebnis, Dateistand), `tests/unit/css-pill-collision.test.mjs` (`.pill.empty` gegen `.empty`), `tests/wish-answer-reader-test.mjs` (Wunschfelder), `tests/unit/name-search.test.mjs` (Namenssuche).
- Der Zähler `tools/german-all.mjs` zählt in jeder Zeile Namen mit dem strengeren Scanner aus Paket 6. Stand je Paket und Kategorie steht in `tools/german-all-state.json`.

## 22.12.2026: Beleg-Archiv, Meldungen, KI und Telegram mit englischen Namen

### Das musst du tun
- **Nichts.** Beim ersten Start stellt Layerholm gespeicherte Einstellungen selbst um. Die Sicherung vor dem Update bleibt der Rückweg.
- **Wenn du Skripte, Webhooks oder die KI-Schnittstelle (MCP) nutzt:** Die neuen Wörter stehen in INSTALLATION.md im Abschnitt „Neue Wörter in gespeicherten Einstellungen“. Alte Wörter nimmt Layerholm in Anfragen weiter an.

### Das ändert sich für dich
- **Erinnerung an Mahnungen.** Die Meldung „Mahnung“ kommt jetzt so an, wie du die Meldungsarten eingestellt hast. Vorher ging sie nie hinaus.
- **Sicherheitsmeldungen der Gast-Pforte.** Sie kommen jetzt auch an. Vorher blieben sie aus.
- **Auskunft nach Art. 15 DSGVO.** Die Datei für Kunden hat englische Schlüssel. Die Texte für den Kunden bleiben deutsch.

### Für Entwickler
- NAMES_VERSION 17: `belegarchiv` → `receipt_archive` (Felder `destination`, `receipts`, `customers`, Zeitpläne `receipt`, `daily`, `weekly`, `manual`), `ai_provider` `aus` → `off`, Meldungsarten in `notify_types`, `tg_group_types`, `webhooks.events` und `notify_queue.type`, Wörter in `ai_jobs.result`. Rückweg getestet, Rechnungen unberührt.
- Webhook-Ereignisse, alt → neu: `mahnung` → `dunning`, `pforte` → `gateway`, `pforte_sicherheit` → `gateway_security`, `zertifikat` → `certificate`, `belegarchiv` → `receipt_archive`. Der Kopf `X-Layerholm-Event` trägt nur die neuen Wörter. Anfragen mit alten Wörtern gelten weiter.
- MCP-Werkzeuge englisch (`stock_search` und weitere), alte Namen und Parameter laufen als Alias. Pfad `profiles/abdeckung` → `profiles/coverage`, Kopf `x-dateiname` → `x-file-name` (Alias).
- Art. 15: Schlüssel `kind`, `created`, `controller`, `customer`, `orders`, `receipts`, `payments`, `dunnings`, `mails`, `notice`. Test: `tests/partial-spools-dsgvo-test.mjs`.

## 21.12.2026: Gast-Pforte und App sprechen Englisch

### Das musst du tun
- **Pforte und App zusammen aktualisieren.** Starte nach dem Update beide neu. Die App zeigt unter *Mehr › Status*, wenn die Versionen nicht zusammenpassen. Bis dahin holt sie nichts von der Pforte ab.
- **Alte Gast-Links bleiben gültig.** Einladungen, Links zum Zurücksetzen und offene Browser-Tabs der Gäste funktionieren weiter. Du musst keinen Gast neu einladen.

### Das ändert sich für dich
- **Gäste sehen keinen Unterschied.** Seiten, Texte und Dateien der Gäste bleiben gleich. Das Auskunftsblatt für Gäste (Art. 15) bleibt auf Deutsch.
- **Wünsche zeigen ihre Nachrichten wieder richtig.** Die Wunschkarte der Werkstatt markiert neue Nachrichten von Gästen, und die Zahl der ungelesenen stimmt wieder.
- **Die Auskunft nennt die Werkstatt.** Kontakt und Werkstattname stehen im Auskunftstext wieder drin. Sie fehlten dort.
- **Der Rückweg über Windows findet die Pforte.** Das Zurückspielen eines Gast-Stands lief bisher ins Leere. Es stellt die Datenbank der Pforte jetzt zurück.
- **Fotos der Wünsche kommen wieder an.** Die App zeigt die Bilder der Gäste an Wunsch und Nachricht.

### Für Entwickler
- **Protokoll 11** spricht englische Namen und englische Werte. Protokoll 10 (englische Namen, teils deutsche Werte) und Protokoll 9 (deutsche Namen) beantwortet die Pforte weiter, jeweils in der Sprache der Anfrage. Die Zuordnung alt zu neu steht in `layerholm/gateway/lib/legacy/wire9.tsv` (Kopie in `layerholm/shared/legacy/wire9.tsv`), gelesen von `sync-names.js`. Der Schlüssel der Pforte heißt in `sync-key.json` jetzt `key`; `loadKey` liest auch `schluessel`.
- **Gast-Dialekt:** Der Header `X-Guest-Dialect: en2` liefert englische Namen und Werte. `en` (die Gast-Seite vom 17.12.2026, falls noch offen) bekommt englische Namen mit den alten Wörtern, ohne Header gelten die deutschen Namen. Tabellen: `layerholm/gateway/legacy/aliases-p2.tsv`, `guest-names.js`, `route-aliases.js`. Alte Routen wie `/api/public/einladung` führen auf `/api/public/invitation`.
- **Datenbank:** `NAMES_VERSION` 14 und `VALUES_VERSION` der Pforte 3. Der Schritt benennt die Einstellungen `pforte_*` in `gateway_*` um, setzt `wish_messages.art` auf `kind` und übersetzt Werte (Zweck, Dateistand, Katalog-IDs). Die Rückwege stehen in `lib/db/names-p2-step.js` und `gateway/legacy/db-values.js`. `layerholm/legacy/steps.json` führt `base` jetzt mit 12, weil Paket 1 die 13 belegt.
- **Gefundene Fehler aus halben Umbenennungen:** Wunschdetail `progress`/`messages`/`unread_messages` statt `stand`/`nachrichten`, `images` statt `bilder`, Nachrichtenart `kind` beim Senden, `apiQueueOffline` in `basics.js`, Windows-Rückweg prüft `gateway\\legacy\\db-names.js`.
- **Typprüfung** liest die Skriptlisten von `tsconfig.browser.json` und `tsconfig.gateway-guest.json` mit Unterordnern.

## 21.12.2026: Kleine Verbesserungen

### Das musst du tun
- **Nichts.** Alles gilt sofort nach dem Update. Was nach außen spricht, ist ab Werk aus.

### Das ändert sich für dich
- **Produktfotos im Angebot.** Im Projekt legst du bis zu 6 Fotos mit Beschriftung ab. Das Angebot führt sie als Positionen ohne Preis auf, im PDF, in der Druckansicht und in der E-Mail. Aus dem Papierkorb kommt das Projekt mit seinen Fotos zurück. Ort und Gerät der Aufnahme entfernt die App. Du schaltest die Funktion unter *Einstellungen › Funktionen* ein, ab Werk ist sie aus.
- **Foto je Rolle.** Auf der Rollenkarte legst du ein Foto der Rolle ab. Es bleibt in der Datenbank, wandert mit jeder Sicherung und verschwindet mit der Rolle. Holst du die Rolle aus dem Papierkorb zurück, kommt das Foto mit. Ort und Gerät der Aufnahme entfernt die App. Du schaltest das unter *Einstellungen › Funktionen* ab.
- **Etiketten: Aufbau wählen und als Bild speichern.** Auf der Etikettenseite wählst du den Aufbau: Standard, QR-Code groß oder nur Text. Mit „Als Bild speichern“ legst du jedes gewählte Etikett als PNG-Bild auf deinem Gerät ab.
- **Hinweise im Druck.** In der Warteschlange legst du je Eintrag Hinweise fest, zum Beispiel „bei 40 %: Magnete einlegen“. Sobald der Druck so weit ist, meldet die App den Hinweis einmal über deine Meldekanäle. Den Drucker steuert sie nicht. Du schaltest das unter *Einstellungen › Funktionen* ab.
- **Fortschritt im Tab-Titel.** Läuft ein Druck, steht vor dem Titel des Browser-Tabs zum Beispiel „▶ 42 %“. Du siehst den Stand auch, wenn der Tab im Hintergrund liegt. Du schaltest das unter *Einstellungen › Funktionen* ab.
- **Farbmischer.** Auf der Lager-Seite wählst du eine Wunschfarbe. Die App schlägt Mischungen aus deinen Rollen vor, mit Anteil und Gramm. Das Ergebnis ist eine Näherung und steht auch so im Fenster.
- **Statuslicht.** Eine WLED-Lampe in deinem Heimnetz zeigt, was die Drucker tun: rot bei Fehler oder Pause, blau beim Druck, grün wenn fertig. Du schaltest die Funktion unter *Einstellungen › Funktionen* ein, ab Werk ist sie aus. Die Adresse der Lampe trägst du unter *Einstellungen › Drucker* ein.
- **Drucker sperren.** Unter der Druckeransicht schreibst du einen Grund auf, zum Beispiel „Düse verstopft“. Die Warteschlange schlägt den Drucker dann nicht vor und schickt ihm keine Datei. Grund und Name stehen in der Warteschlange, im Drucker-Umschalter und im Dashboard. Der Drucker selbst bekommt nichts davon mit. Du schaltest das unter *Einstellungen › Funktionen* ab.
- **Drucke mit Sternen bewerten.** Im Dialog eines Drucks vergibst du 1 bis 5 Sterne. Die Liste im Verlauf zeigt sie und filtert nach Mindeststernen und nach Material und Farbe („PETG Weiß“ ab 4 Sternen). Du schaltest das unter *Einstellungen › Funktionen* ab.
- **Lieferzeit je Sorte und Händler.** Im Steckbrief einer Sorte trägst du eine Lieferzeit in Tagen ein. Für Händler schreibst du in *Einstellungen › Einkauf* je Zeile „Name: Tage“. Der Bestellvorschlag nutzt zuerst die Zeit der Sorte, dann die des Händlers und sonst den bisherigen Vorlauf.
- **Snapmaker U1.** Du findest den Drucker in der Modellliste bei Klipper (Moonraker). Er ist nicht an einem echten Gerät geprüft.
- **Kürzere QR-Codes.** Gedruckte Codes für Deckel, Rollen, Fächer und Teile tragen jetzt `/R7` statt `/R/7`. Der Link ist ein Zeichen kürzer. Bei langen Adressen wird der Code dadurch kleiner und lässt sich besser scannen. Alte Aufkleber und Chips funktionieren weiter.
- **Rollenname an der Waage.** Die Auswahl zeigt zuerst Material und Farbe, danach den Hersteller, zum Beispiel „PLA Rot · Sunlu“. Der Name darf 36 Zeichen lang sein. Die Waage braucht dafür kein neues Programm.
- **Rollen mit 250 g.** Beim Anlegen einer Rolle wählst du jetzt auch 0,25 kg. Das gilt für Rolle, Leerspule und Rest.
- **Set gegen einzelne Rollen vergleichen.** Verkauft ein Shop ein Set, trägst du am Link ein, wie viele Rollen darin liegen. Der Einkaufszettel rechnet dann Packungen, Preis je Rolle und Preis je Kilo aus und markiert das günstigste Angebot für deine Menge.

### Für Entwickler
- Farbmischer: `lib/inventory/color-mixer.js` (Route `mixer/recipe?color=&grams=`, Mischen im linearen Licht, Suche über höchstens 24 Farben in 10-%-Schritten), Oberfläche `public/color-mixer.js`, Funktion `color_mixer` (ab Werk an), keine Schemaänderung. Tests: `color-mixer-test.mjs`, `color-mixer-edge-test.mjs`, `unit/color-mixer.test.mjs`.
- Statuslicht: `lib/printers/status-light.js` (Routen `statuslight/config|test`, Timer alle 5 s, `lightPlan`, `hostError` mit `hostPrivate` aus `power-scan.js`, Ports aus `scanPorts()`), Oberfläche `public/status-light.js`, Funktion `status_light` (ab Werk aus), Adresse in der Einstellung `status_light` (keine Schemaänderung), Schreibrechte nur für Admins (`ADMIN_ONLY`). Tests: `status-light-test.mjs` mit `fake-wled.mjs`, `status-light-edge-test.mjs`, `unit/status-light.test.mjs`.
- Neue Tabelle `quote_photos` (`id`, `project_id` mit `ON DELETE CASCADE` auf `projects`, `caption`, `image` BLOB, `bytes`, `created_at`), additiv per `CREATE TABLE IF NOT EXISTS` in `lib/db/schema.js`. `lib/billing/quote-photos.js` (Routen `quotephoto/list|image|save|update|remove`, `withQuotePhotos` hängt `photos` an das Angebot), `drawPhotoPosition` in `lib/pdf/receipt-pdf.js`, `rePhotoRowsHtml` in `public/invoice-print.js`, Oberfläche `public/quote-photos.js`, Funktion `quote_photos` (ab Werk aus). `photoFromDataUrl` aus `lib/inventory/spool-photo.js` prüft und säubert das JPEG. Der Export „Alles als ZIP“ lässt die Tabelle aus. Tests: `tests/quote-photos-test.mjs`, `tests/quote-photos-edge-test.mjs`, gemeinsame Vorlage `tests/jpeg-fixture.mjs`.
- Neue Tabelle `spool_photos` (`spool_id` PRIMARY KEY mit `ON DELETE CASCADE` auf `spools`, `image` BLOB, `bytes`, `created_at`), additiv per `CREATE TABLE IF NOT EXISTS` in `lib/db/schema.js`. `lib/inventory/spool-photo.js`: `stripJpeg` (entfernt APPn und COM, schneidet nach dem Endmarker ab, prüft Segmente), Routen `spoolphoto/ids|image|save|remove`, Funktion `spool_photo`. Der Export „Alles als ZIP“ lässt die Tabelle aus. Tests: `tests/spool-photo-test.mjs` (auch Sicherung und alte Datenbank), `tests/spool-photo-edge-test.mjs`.
- Etiketten-Aufbau: `LAYOUTS` und `layoutGeometry` in `lib/labels/label-sheet.js`, Routen `labels/layouts` und `labels/item.svg`, Parameter `layout` bei `labels/sheet.html`. Bild speichern im Browser: `public/label-image.js` (SVG auf Leinwand, 300 dpi, keine Datenbankänderung). Tests: `tests/label-layout-test.mjs`, `tests/label-layout-edge-test.mjs`.
- Neue Spalte `planned_prints.hints` (TEXT, JSON `[{pct, text}]`, additiv per `addCol`, ältere Stände ignorieren sie). `lib/printing/print-hints.js` (`cleanHints`, `parseHints`, `dueHints`), `queueHintDuring` in `lib/printing/queue.js` (von `updateProgress` in `orders.js` gerufen, Meldeschlüssel `hint:<Auftrag>:<Prozent>` sorgt für einmal je Druck), `PUT planned/<id>` mit `hints`, Funktion `print_hints`. Tests: `tests/unit/print-hints.test.mjs`, `tests/print-hints-test.mjs`, `tests/print-hints-edge-test.mjs`.
- `public/tab-progress.js` (`tabpPrefixFor`, `tabpRefresh`, Takt 20 s aus `printer/list`), Funktion `tab_progress`; `routerSetTitle` merkt den Seitentitel in `routerBaseTitle`. Tests: `tests/unit/tab-progress.test.mjs`, `tests/tab-progress-edge-test.mjs`. Keine Datenbankänderung.
- Neue Spalten `printers.lock_reason`, `printers.locked_by` und `printers.locked_at` (additiv per `addCol`, ältere Stände ignorieren sie). `lib/printers/printer-lock.js` (`lockOf`, `lockedPrinters`, `assertNotLocked`, `createLockRoutes`), Route `POST/DELETE printer/lock`, Funktion `printer_lock`. Queue (`printerFitFor`, Zeitplan, `queueSendTarget`) und `printersOverview` lesen die Sperre. Tests: `tests/printer-lock-test.mjs`, `tests/printer-lock-edge-test.mjs`.
- `spoolListName` in `lib/scale/scale-text.js` baut den Namen für Auswahl und Wartehinweis der Waage (`SPOOL_NAME_MAX` 36). Test: `tests/unit/scale-spool-name.test.mjs`.
- Neue Spalten `shopping.pack_qty`, `shopping.pack_qty2` und `shop_links.pack_qty` (Rollen je Packung, Vorgabe 1), additiv über den normalen Schema-Weg. Ältere Stände ignorieren sie. `PUT /api/shopping/<id>/links/<link>` setzt den Wert für gefundene Shops. Rechnung in `lib/inventory/pack-price.js`. Tests: `tests/pack-price-test.mjs`, `tests/pack-price-edge-test.mjs`.
- `prints.rating` (INTEGER 1 bis 5, leer = nicht bewertet; neue Spalte per `addCol`, ältere Versionen ignorieren sie). `lib/printing/print-rating.js` (`cleanRating`, `ratingFilter`), Filter `?r=` und `?mat=` bei `GET prints` und `GET prints/stats`. Funktion `print_rating`. Tests: `tests/print-rating-test.mjs`, `tests/print-rating-edge-test.mjs`.
- `sorts.lead_days` (INTEGER, neue Spalte per `addCol`), Einstellung `shop_lead_days` (Text, Zeilen „Händler: Tage“), `lib/inventory/lead-times.js`. Test: `tests/reorder-test.mjs`.
- Modell `U1` in `PRINTER_MODELS`, `DRAWING_MODELS` (Bauart `box`), `KIND` der Wartung und `IMPORT_KLIPPER`. Test: `tests/snapmaker-u1-test.mjs`.
- `lib/util/qr-link.js` (`qrLink`, `parseQrLink`): Kurzform für gedruckte QR-Codes, Server (`redirectQrCode`, NFC) und Browser (`scan.js`, `usb-scanner.js`, `nfc.js`) lesen beide Formen. NFC-Chips und Waage behalten die alte Form. Tests: `tests/unit/qr-link.test.mjs`, `tests/qr-redirect-test.mjs`.
- Namen und gespeicherte Werte auf Englisch (Paket 6, Datenbank-Schritt 18, alt → neu): Halter `griff/flach/klemm/eigen` → `handle/flat/clip/own` und Etikettenart `rolle/teil/fach/deckel` → `spool/part/compartment/lid` (`label_prints.mount`, Anfragen von `/api/labels/*`, Browser-Links `#etiketten?kind=`), Rückfrage-Art `raus` → `out`, Kopfzeile `X-Druckbar` → `X-Printable` (der Download sendet beide Namen), Typen `BuchGrund` → `BookingReason`, `HaZustand` → `HaEntityState`, `Zeitraum` → `Period`, Konstanten `*_PRO_*` → `*_PER_*`. Die Prometheus-Werte `good/flawed/failed/partial` bleiben wie sie sind. Alte Anfragen und alte Datenbanken werden über `legacy/aliases-p6.tsv` und `legacy/values-p6.json` weiter angenommen. Neue Prüfungen: `tests/unit/css-classes.test.mjs`, `label-values-alias.test.mjs`, `sql-old-values-legacy.test.mjs`, `archive-header-legacy.test.mjs`.

## 21.12.2026: Fünf kleine Funktionen

### Das musst du tun
- **Nichts.** Die Änderungen gelten sofort nach dem Update. Neue Schalter stehen unter *Einstellungen › Funktionen*.

### Das ändert sich für dich
- **Warteschlange: Priorität und Umsortieren.** Jeder Eintrag hat eine Priorität: *normal*, *hoch* oder *eilig*. Mit ↑ und ↓ schiebst du ihn eine Stelle nach oben oder unten, auch mit der Tastatur. Die Liste sortiert erst nach Priorität, dann nach Reihenfolge. Die App merkt sich die Reihenfolge. Ein neuer Eintrag steht hinten in seiner Gruppe. Den Schalter findest du unter *Priorität und Reihenfolge in der Warteschlange*.
- **Angebot: Verkaufskanal und Verpackung.** Unter *Einstellungen › Rechnungen & Angebote* legst du Kanäle an, zum Beispiel für Etsy oder den Markt, mit Prozent und festem Betrag. In der Kalkulation wählst du den Kanal und trägst die Verpackung ein. Die App rechnet die Gebühren in den Preis und zeigt, was dir danach bleibt. Im Angebot und in der Rechnung stehen Verpackung und Gebühren als eigene Zeilen. Die Summe bleibt gleich. Einschalten kannst du die Funktion unter *Einstellungen › Funktionen › Verkaufskanäle und Verpackung*.
- **Maßstab-Rechner.** Unter *Mehr › Maßstab* gibst du das Ist-Maß und das Soll-Maß ein und bekommst die Prozent für den Slicer, auch für Breite, Tiefe und Höhe einzeln. Ein Maßstab wie 1:87 rechnet die Seite ebenfalls in Prozent um. Der Rechner arbeitet nur auf deinem Gerät. Den Schalter findest du unter *Maßstab-Rechner*.

- **Heiz-Warnung.** Heizen mehrere Drucker gleichzeitig auf, meldet dir die App das über deine Benachrichtigungen. Du stellst ein, ab wie vielen Druckern oder ab wie vielen geschätzten Watt sie warnt. Die App schaltet keinen Drucker ab. Der Schalter ist ab Werk aus. Ungeprüft: getestet nur mit erfundenen Druckerdaten.
- **Wandanzeige.** Unter *Mehr › Wandanzeige* siehst du alle Drucker groß auf einem Bildschirm an der Wand: Stand, Fortschritt, Restzeit, Endzeit und bei laufenden Drucken ein Kamerabild. Die Seite aktualisiert sich selbst und lässt sich auf Vollbild schalten. Sie ist nur zum Lesen und nur nach der Anmeldung offen, ein Konto mit der Rolle *Nur ansehen* reicht. Einschalten kannst du sie unter *Einstellungen › Funktionen › Wandanzeige*. Ungeprüft: Sie lief bisher nur mit erfundenen Druckerdaten, nicht an einem echten Drucker.

### Für Entwickler
- Heiz-Warnung: `lib/printers/heat-watch.js` (`isHeating`, `heatLoad`, `heatLimit`, `createHeatWatch`, Zeitgeber alle 15 s, Meldungsart `heat`), Einstellungen `heat_warn_count` und `heat_warn_watts`, Funktion `heat_warning` (ab Werk aus), Oberfläche `public/heat-warning.js`. Test: `tests/unit/heat-watch.test.mjs`. Keine Datenbankänderung.
- Wandanzeige: `public/wall-display.js` (Seite `#wall`, Funktion `wall_display`, ab Werk aus), liest nur `printer/list`, `printer/live` und `printer/snapshot`. Test: `tests/wall-display-test.mjs` (Zugang und Rechte), Bilder und Ablauf in `tests/small5-edge-test.mjs`. Keine Datenbankänderung.
- Maßstab-Rechner: `public/scaling.js` (Seite `#scaling`, Funktion `scaling_tool`, rein im Browser), Test `tests/unit/scaling-calc.test.mjs`. Keine Datenbankänderung.
- Verkaufskanäle: `lib/billing/offer-extras.js` (Prüfung der Vorlagen, Aufteilung in Ware, Verpackung und Gebühr), Einstellung `sales_channels`, Funktion `sales_channels`, Oberfläche `public/sales-channels.js`. Die Zeilen stehen in `lines` des Belegs, die Summen bleiben unverändert (XRechnung und ZUGFeRD unverändert aufgebaut). Datenbank: zwei neue Spalten `projects.quote_channel` und `projects.quote_packaging` (`addCol`, beim Start). Rückweg: Spalten bleiben ungenutzt stehen, ein älterer Stand ignoriert sie. Test: `tests/offer-channels-test.mjs`.
- `lib/printing/queue-order.js` (Priorität, Verschieben, Sortierregel), Routen `PUT planned/<id>` mit `priority` und `POST planned/<id>/move` in `lib/http/routes-printer.js`, Sortierung in `plannedList` (`lib/printing/scheduled-prints.js`), Funktion `queue_order`.
- Datenbank: zwei neue Spalten `planned_prints.priority` (0 bis 2, Standard 0) und `planned_prints.position`. Sie entstehen beim Start (`addColumnIfMissing`). Rückweg: die Spalten bleiben ungenutzt stehen, ein älterer Stand ignoriert sie.
- Test: `tests/queue-priority-test.mjs`.

## 21.12.2026: Einstieg leichter: Umzug aus Spoolman und Bambuddy, Beispieldaten, Problem melden, Hinweis auf neue Versionen, „Reicht die Rolle?“

### Das musst du tun
- **Nichts.** Die neuen Funktionen sind Angebote. Den Hinweis auf neue Versionen schaltest du selbst ein (ab Werk aus).

### Das ändert sich für dich
- **Umzug aus Spoolman und Bambuddy.** Unter *Einstellungen › Datensicherung & Export › Import* liest du jetzt den Spoolman-Export (CSV oder JSON) und den Bambuddy-Export (CSV) ein. Auch deinen Spoolman im Heimnetz kannst du direkt abfragen. Layerholm übernimmt Hersteller, Material, Farbe, Rollengewicht, Restgewicht, Preis, Lagerort und Kaufdatum. Düsen- und Betttemperatur aus Spoolman landen als Sorte im Steckbrief.
- **Dubletten und Rückgängig.** Die Vorschau zeigt, was es schon gibt, und lässt es aus. Jeden Import kannst du zurücknehmen.
- **Sicher eingelesen.** Eine Datei darf 20 MB und 5000 Zeilen haben. Beginnt eine Zelle mit `=`, `+`, `-` oder `@`, lässt Layerholm dieses Zeichen weg. Spoolman liest Layerholm nur aus dem Heimnetz, ohne Weiterleitung, und ändert dort nichts.

- **Beispieldaten laden.** Im Einrichtungsassistenten, auf der leeren Lagerseite und unter *Einstellungen › Datensicherung & Export* legt der Knopf *🧪 Beispieldaten laden* erfundene Daten an: drei Drucker als Attrappen ohne Verbindung, Rollen, Drucke, Projekte, Kunden, Kosten und drei Druckwünsche. Jeder Eintrag trägt „(Beispiel)“ im Namen. *Beispieldaten entfernen* löscht genau diese Einträge mit einem Klick. Hast du schon eigene Daten, fragt die App vorher nach.

- **Neue Versionen finden.** Im Einrichtungsassistenten (Schritt 5) und unter *Mehr › Status › Updates* schaltest du die tägliche Suche nach einer neuen Version ein. Sie ist ab Werk aus. Layerholm fragt einmal am Tag bei GitHub nach, vergleicht nur die Versionsnummer, meldet eine neuere Version mit Link auf die Neuerungen und installiert nichts.

- **Problem melden mit fertigem Text.** *Hilfe › Fehler melden* und der Diagnose-Dialog zeigen jetzt einen fertigen Text für ein GitHub-Issue. Er enthält Version, System, Gerät, Druckermodelle, Schritte zum Nachstellen, Platz für deine Beschreibung und eine Kurzdiagnose. Adressen, Namen, Seriennummern und Schlüssel stehen nicht darin. Du kopierst den Text und öffnest die Issue-Seite über einen Link. Layerholm sendet nichts selbst.

- **„Reicht die Rolle?“ ist geprüft und beschrieben.** Die Warnung in der Warteschlange und beim Druckstart gab es schon. Jetzt steht im Handbuch, dass die App 3 % plus 5 g Reserve rechnet und bei unbekanntem Restgewicht schweigt.

### Für Entwickler
- „Reicht die Rolle?“: neuer Test `tests/unit/spool-enough.test.mjs`, Code unverändert.
- Problem melden: `GET report` baut den Text (`lib/core/report-text.js`), Dialog in `public/help.js`. Test: `tests/report-text-test.mjs`.
- Update-Prüfung: `statusUpdateSwitch` in `public/status.js`, Frage im Assistenten (`AUTH_WIZARD_UPDATE_CARD` in `public/setup.js`). Test: `tests/update-optin-test.mjs`. Die Prüfung selbst steht unverändert in `lib/core/update-check.js`.
- `lib/core/demo.js`: `seedPrinters`, `seedWishes`, `seedGuard` (409 ohne `mixed: true` bei eigenen Einträgen), Drucker werden einzeln in `demo_rows` gemerkt (`rememberPrinters`), `REF` kennt `printer_id`. Test: `tests/demo-test.mjs`.
- `lib/util/importer.js` (`readTable` erkennt JSON und Bambuddy, `bambuddyRows`, `plainText` gegen Formel-Anfänge, Spalten `nozzle_temp` und `bed_temp`), `lib/util/import-export.js` (Dubletten je Art über `DUPLICATE_KEY`, Sorten aus Temperaturen mit Rückgängig, `IMPORT_MAX_ROWS`, Spoolman-Abruf mit `hostPrivate`, `redirect: 'error'` und begrenzter Antwort). `hostPrivate` ist aus `lib/power/power-scan.js` exportiert.
- Test: `tests/import-move-test.mjs`. Datenbank und Leitung App ↔ Pforte unverändert (`last_import` hat optional `sorts`).

## 21.12.2026: Abzeichen für Meilensteine

### Das ändert sich für dich
- **Neue Seite Abzeichen** unter *Mehr › Auswertung*. Sie zeigt elf Meilensteine: erster Druck, 10, 100 und 1000 Drucke, 1, 10 und 100 kg Filament, 100 Druckstunden, erste leere Rolle, Waage benutzt und 30 Tage ohne Fehldruck. Bei den offenen siehst du, wie weit du bist.
- **Kurzer Hinweis** auf jedem Gerät, wenn du ein Abzeichen erreichst. Beim ersten Start nach dem Update bleibt es still.
- Die Abzeichen gehören zur Werkstatt und gelten für alle, die sie nutzen. Ein erreichtes Abzeichen bleibt, auch wenn du alte Drucke löschst.
- Die App rechnet alles aus deinen eigenen Daten und sendet nichts nach außen.
- **Abschalten:** *Einstellungen › Funktionen › Auswertung › Abzeichen*.

### Für Entwickler
- Neu `lib/billing/badges.js` (`createBadges`, Route `GET badges`), `public/badges.js`. Die erreichten Abzeichen merkt sich die App in `alert_state` unter `badge:<id>`: neuer Schlüssel in einer bestehenden Tabelle, kein Schema-Wechsel. Leitung App ↔ Pforte und Installer unverändert. Tests: `tests/month-badges-test.mjs`, `tests/unit/badges-streak.test.mjs`, `tests/unit/month-review-cards.test.mjs`, `tests/fun-edge-test.mjs`.

## 21.12.2026: Monatsrückblick als Karten

### Das ändert sich für dich
- **Neue Seite Monatsrückblick** unter *Mehr › Auswertung*. Eine Reihe Karten zeigt Drucke, Druckstunden, Filament in kg mit den Farben, Kosten, beliebteste Farbe und Material, längsten Druck und Erfolgsquote.
- Mit den Knöpfen oben wählst du frühere Monate.
- **Als Bild speichern:** Jede Karte lässt sich als PNG sichern, hell oder dunkel je nach deinem Aussehen. Das Bild entsteht auf deinem Gerät. Auf den Karten stehen keine Namen von Drucken, Gästen oder Kunden.
- Hat dein Strommesser Werte vom eigenen Strom, nennt die Kostenkarte die Kilowattstunden daraus. Das ist an einer echten Solaranlage noch ungeprüft.
- **Abschalten:** *Einstellungen › Funktionen › Auswertung › Monatsrückblick*.

### Für Entwickler
- Neu `lib/billing/month-review.js` (`createMonthReview`, Route `GET monthreview?month=YYYY-MM`), `public/month-review.js` (Karten aus `monthReviewCards`, Bild per Canvas). Keine Datenbank-Änderung, Leitung App ↔ Pforte und Installer unverändert.

## 21.12.2026: Kleine Bilder beim Wiegen und Trocknen

### Das ändert sich für dich
- **Zeichnung beim Wiegen.** Im Fenster „Mit Waage wiegen“ siehst du jetzt eine Spule auf einer Waage.
- **Zeichnung beim Trocknen.** Im Fenster zum Trocknen einer Rolle siehst du eine Trockenbox mit Wärme und Feuchtigkeit.
- Die Zeichnungen sind selbst gemacht und passen zum hellen und dunklen Aussehen. Sie bewegen sich nur, wenn dein Gerät Bewegung erlaubt.
- **Abschalten:** *Einstellungen › Funktionen › Komfort › Kleine Bilder beim Wiegen und Trocknen*. Das Update ändert sonst nichts.

### Für Entwickler
- Neu `public/illustrations.js` (`illustrationsHtml`), Funktion `illustrations`. Reines Browser-Teil: keine Datenbank-Änderung, keine Änderung an der Leitung App ↔ Pforte, kein Installer. Test: `tests/unit/illustrations.test.mjs`.

## 22.12.2026: Interne Aufräumarbeit

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update.

### Das ändert sich für dich
- **Interne Aufräumarbeit, für dich ändert sich nichts.** CSV-Dateien für Import und Export behalten ihre deutschen Spaltenköpfe. Ältere Sicherungen spielst du weiter ein.

### Für Entwickler
- Datenbank Schritt 16 (`NAMES_VERSION` 16, mit Paket 5 17): `legacy/names-p4.json` enthält neben den Spalten die Einstellungen `complete_plan` (vorher `komplett`), `receipt_archive` (vorher `belegarchiv`) und `ha_restored`. Der Abschnitt `settingJson` benennt Schlüssel und Wörter im JSON einzelner Einstellungen um (`backup_levels`, `backup_receipts_full`, `backup_nas_space`, `receipt_archive_status`; Zeitplan `daily`, `weekly`, `monthly`, `per_receipt`, `manual`). `settingJsonMoved` in `lib/db/values-json.js` wirkt vor und zurück. Anfragen mit den alten Wörtern nimmt `lib/backup/old-words.js` an, der Browser liest sie über `legacyValue` in `public/legacy/old-names.js`. Test: `tests/unit/backup-words-legacy.test.mjs`.
- Die Aufräumliste `delete-list.json` hat englische Felder (`kind`, `name_check`, `salt`, `gateway_ref`). Die alte Form wird gelesen, `deleteListBack` schreibt sie für den Rückweg zurück. Test: `tests/unit/delete-list-legacy.test.mjs`.
- Zeitraum: `all`, `month`, `last_month` und die Einheiten `day`, `month`, `year`; der Server nimmt die alten Wörter an (`lib/util/legacy/period.json`), der Browser übernimmt die gespeicherte Wahl einmal. Test: `tests/unit/period-legacy.test.mjs`.
- Der Zähler `tools/german-all.mjs` ersetzt `german-names` und `german-props`. Alte Namen liegen nur noch in `legacy`-Ordnern (`layerholm/legacy/`, `tools/legacy/`).
- Neu: `tools/name-owner-map.json` (jede Datei gehört einer Gruppe), `layerholm/shared/legacy-files.js` (Alias-, Namens- und Werte-Dateien je Gruppe, `steps.json` mit reservierten Datenbank-Versionen). Die Datenbank-Namen und Werte-Tabellen lesen diese Dateien zusätzlich. Datenbank und Leitung bleiben sonst unverändert.
- Skripte, Werkzeuge, Docs und Test-Helfer sind englisch. Alte Schalter und Schlüssel laufen über Alias-Tabellen weiter.
- Windows-Setup: Der Dienst-Starter heißt `layerholm-service.exe` (vorher `layerholm-dienst.exe`), die Lizenzdatei `LICENSES-WINDOWS.txt`. Der Dienstname `Layerholm` bleibt. Das Update entfernt den alten Dienst mit dem alten Starter, löscht die alten Dateien und richtet den Dienst mit dem neuen Starter ein. Der Rückweg-Befehl findet beide Namen. Getestet auf der Windows-Test-VM (Update, Rückweg, Deinstallation), Test: `tests/unit/windows-service-legacy.test.mjs`.
- Home-Assistant-Add-on: Die alten Optionen `gast_pforte` und `druckordner_privat` stehen nicht mehr im Schema. Home Assistant behält den gespeicherten Wert, gibt ihn aber nicht mehr an das Add-on weiter. `lib/ha/options-migration.js` liest ihn beim Start über die Add-on-Schnittstelle, speichert die Optionen unter den neuen Namen und wendet den Wert im selben Start an. Test: `tests/unit/ha-options-legacy.test.mjs`. Installer geändert, Datenbank und Leitung nicht.

## 21.12.2026: Dashboard „Auf einen Blick“ und Diagrammart wählbar

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update.

### Das ändert sich für dich
- **Echtes Dashboard.** *Auf einen Blick* zeigt jetzt Kacheln für Drucker (Stand und Restzeit), Rollen fast leer, Nachbestellen, Wartung, Druckwünsche, Termine heute und diese Woche, Warteschlange, Lager (Rollen, Restmaterial, Wert), Trockenbox, Waage und den letzten Druck. Eine Kachel erscheint nur, wenn ihre Funktion eingeschaltet ist und dein Konto die zugehörige Seite sehen darf. Die Zahlen kommen aus dem, was Layerholm schon weiß. Die Seite fragt keinen Drucker zusätzlich ab.
- **Kacheln selbst wählen und sortieren.** Mit *⚙ Kacheln anpassen* hakst du an, was du siehst, und schiebst die Kacheln mit den Pfeilen nach oben oder unten. Das geht auch mit der Tastatur. Die Wahl gilt für dein Konto auf allen Geräten. Am Handy stehen die Kacheln untereinander, am PC in bis zu drei Spalten.
- **Diagrammart wählbar.** In der *Übersicht* wählst du bei jedem Diagramm *Balken*, *Linie* oder *Fläche*, bei Anteilen (Ausgaben nach Kategorie, Verbrauch nach Material) auch *Torte*. Tippst du auf einen Wert, steht er unter dem Diagramm. Die Werte gibt es auch als Tabelle. Die Diagramme sind in hellem und dunklem Aussehen gut lesbar. Die Wahl gilt je Diagramm und Konto.

### Für Entwickler
- `lib/core/glance.js` (Kachelliste `GLANCE_TILES`, Sichtbarkeit je Kachel aus Funktionsschalter und `allowed()`, `PUT glance/layout`), `lib/core/glance-tiles.js` (Daten je Kachel), Einstellungen `glance_layout` und `chart_types` (je Benutzer-ID, nicht in `GET settings`), `comfort/charttypes` in `lib/core/custom-view.js`; Rechte in `lib/auth/auth.js` (Nur ansehen darf die eigene Wahl speichern, API-Schlüssel nicht).
- `GET glance` antwortet jetzt `{ available, layout, tiles }` statt der alten festen Felder. `public/charts.js` zeichnet Balken, Linie, Fläche und Torte als eigenes SVG; `public/analysis.js` nutzt es für vier Diagramme.
- Tests: `tests/glance-dashboard-test.mjs`, `tests/dash-edge-test.mjs`, `tests/unit/charts.test.mjs`. Datenbank und Leitung App ↔ Pforte unverändert.

## 21.12.2026: Interne Aufräumarbeit

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update.

### Das ändert sich für dich
- **Interne Aufräumarbeit, für dich ändert sich nichts.** Bedienung, Seiten und Texte bleiben gleich. Der Fragenkatalog der Materialberatung und die Vorschläge in den Wünschen deiner Gäste bleiben erhalten.

### Für Entwickler
- Sync: 28 Leitungswörter (`art`, `von`, `zeit`, `grund`, `hinweis`, `offen`, `nutzlast`, `ereignisse`, `katalog`, `vorschlag` u. a.) stehen in `INTERNAL_ENGLISH` (`shared/sync-names.js`) und heißen in App und Pforte englisch. Protokoll 9 trägt weiter die deutschen Namen, Protokoll 10 ist unverändert; alte und neue Gegenstelle verstehen sich in beide Richtungen. Der Gastdialekt (`guest-names.js`) übersetzt an der Kante; die Gast-Seiten bleiben unverändert.
- Datenbank der App: `NAMES_VERSION` 13. Die Einstellung `pforte_katalog` hat englische Schlüssel (`questions`, `answers`, `points`, `exclusions`, `follow_up`, `short`); Teil in `lib/db/values-json.js`, Rückweg mit `--values-back`.
- Datenbank der Pforte: `VALUES_VERSION` 2. Katalog, Angebot (`materialien` → `materials`) und der Vorschlag im Wunsch (`wishes.proposal`) tragen englische Schlüssel; Schritt in `gateway/lib/db-values.js`, gemeinsamer Code in `shared/json-keys.js` (Kopie in `gateway/lib/`). Der Rückweg zur vorigen Pforte schreibt die deutschen Schlüssel zurück, wenn diese sie nicht kennt.
- Auskunft nach Art. 15, Löschliste, Zähler des Löschprotokolls und die Spalte `wish_messages.art` bleiben deutsch.
- Tests: `tests/unit/namen2.test.mjs` (neu); Hilfsdateien und Erwartungen in rund 40 Tests an die englischen Namen angepasst.

## 21.12.2026: Windows-Setup: Wahl „nur auf diesem PC“, in der App umstellbar

### Das musst du tun
- **Nichts**, wenn alles so bleiben soll wie bisher. Ein Update behält „im Heimnetz“.
- Willst du Layerholm nur an diesem PC benutzen, wähle im Setup auf der Seite **Erreichbar** den Punkt *Nur auf diesem PC*. Das geht auch später in der App.

### Das ändert sich für dich
- **Neue Setup-Seite „Erreichbar“.** Du wählst zwischen *Auf diesem PC und im Heimnetz* (wie bisher) und *Nur auf diesem PC*. Bei „Nur auf diesem PC“ kommt nur der Browser an diesem Rechner an Layerholm heran. Handy und Tablet bleiben draußen, und das Setup öffnet keine Firewall-Regel. Bei einem Update bleibt deine Wahl bestehen. Für stille Installationen gibt es `/LISTEN=local` und `/LISTEN=network`.
- **In der App umstellen:** *Einstellungen › Konto & Benutzer › Erreichbar* (nur Administratoren, auch unter Linux). Die Änderung gilt, sobald du den Dienst neu startest. Die App sagt dir das beim Umstellen.
- **Setup-Wahl gilt:** Änderst du „Erreichbar“ im Setup oder gibst `/LISTEN=…` an, ersetzt das die Einstellung aus der App. Ein Update ohne Änderung lässt die Einstellung aus der App stehen.
- **Zurück ins Heimnetz unter Windows:** Die App darf die Windows-Firewall nicht ändern. Starte das Setup noch einmal und wähle *Auf diesem PC und im Heimnetz*. Die App weist dich beim Umstellen darauf hin.
- **Docker und Home-Assistant-Add-on:** Dort lässt sich die Einstellung nicht ändern, weil der Port von außen auf den Container zeigt. Setzt du die Umgebungsvariable `HOST`, ist die Einstellung ebenfalls gesperrt.
- **Gast-Pforte:** Die Gast-Pforte (Port 3100) hat eine eigene Firewall-Regel und bleibt in beiden Fällen im Heimnetz erreichbar. Setup und App sagen das jetzt auch.
- Es gibt keinen eigenen Schalter: Die Vorgabe ändert nichts am bisherigen Verhalten, und die Wahl ist selbst die Einstellung.

### Für Entwickler
- Neu `lib/http/listen-scope.js`: `listenPlan` (Vorrang: Umgebung `HOST` > Einstellung `listen_scope` > Setup-Vorgabe `LAYERHOLM_BIND_DEFAULT=local` > Heimnetz; Docker/HA fest auf Heimnetz) und die Route `GET/PUT auth/listen` (nur Admin; 409 bei gesperrt). `server-start.js`: `openPort` nimmt `hosts`; bei „lokal“ bindet `127.0.0.1` und zusätzlich `::1` über einen `net`-Server, der die Sockets an den HTTP-Server weiterreicht.
- Datenbank: neuer Schlüssel `listen_scope` in `settings`, kein Schema-Wechsel. Bewusste Setup-Wahl: das Setup legt `listen-reset.flag` im Datenordner an, `bindResetApply` löscht beim Start den Schlüssel und die Marke. Leitung App ↔ Pforte unverändert.
- Setup (`tools/windows/layerholm.iss`): Seite `ScopePage`, Dienst-XML bekommt `LAYERHOLM_BIND_DEFAULT=local` nur bei „lokal“, die zwei Firewall-Regeln `Layerholm (Heimnetz)` und `Layerholm (Druckersuche)` mit `Check: ScopeNetwork`, `PreviousData`-Schlüssel `Erreichbar`.
- Tests: `tests/unit/bind-plan.test.mjs`, `tests/unit/windows-setup.test.mjs`, `tests/bind-scope-test.mjs` (echter Start: 127.0.0.1 und ::1 erreichbar, LAN-Adresse abgewiesen). Geprüft auf der Windows-Test-VM: Update, frische Installation und Deinstallation.

## 21.12.2026: Docker: Beispiel mit HTTPS und Vorlage für Unraid

### Das musst du tun
- **Nichts.** Die Dateien sind ein Zusatzangebot.

### Das ändert sich für dich
- **Beispiel mit HTTPS.** Im Paket liegen jetzt `docker-compose.https.yml` und `Caddyfile.example`. Damit startest du neben Layerholm einen Caddy, der HTTPS übernimmt. Die Anleitung steht in den Dateien und in der Einrichtungsanleitung (Kapitel 5, Docker).
- **Vorlage für Unraid.** Die Datei `unraid-template.xml` im Paket füllt Port, Datenordner, Zeitzone und Benutzer-IDs für Unraid aus.
- **Hinweis zum Prüfen.** Die Einrichtungsanleitung zeigt jetzt, wie du mit `docker compose ps` siehst, ob Layerholm läuft (`healthy`). Die Prüfung selbst gab es schon.
- Die Beispiele sind noch nicht auf einem echten NAS oder Unraid getestet.

### Für Entwickler
- `docker-compose.https.yml`, `Caddyfile.example`, `unraid-template.xml` stehen in `EXTRA.haupt` (`tools/package-contents.mjs`), nur im Hauptpaket. Caddy hat im Netz `172.28.0.0/24` die Adresse `172.28.0.2`.
- Test: `tests/unit/docker-extras.test.mjs` (Aufbau, Abgleich mit `docker-compose.yml` und Dockerfile). Datenbank und Leitung App ↔ Pforte unverändert.

## 21.12.2026: Live-Bild öffnen auch im Tablet und auf der Druckerseite

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update.

### Das ändert sich für dich
- **Live-Bild öffnen an mehr Stellen.** Sendet ein Drucker sein Kamerabild nur als Live-Video (zum Beispiel der Creality K2 mit Original-Firmware), gibt es den Knopf „📺 Live-Bild öffnen“ jetzt auch auf der Kachel des Druckers im Werkstatt-Tablet und auf der Druckerseite, nicht nur unter *Kamera testen*. Der Knopf öffnet die Live-Seite des Druckers in einem neuen Tab. Du siehst den Knopf nur, wenn du die Druckeradresse sehen darfst. Konten mit „Nur ansehen“ und API-Schlüssel sehen ihn nicht. Bei allen anderen Druckern ändert sich nichts.

### Für Entwickler
- Neue Route `GET printer/camera-live?id=` (`lib/http/routes-printer.js`): `{ live_only, live_url? }`. Fragt nur Moonraker- und Creality-Drucker ohne Zusatzkamera (einfaches Standbild), über die Kamera-Schleuse (5 Minuten gemerkt); Bambu bleibt unberührt. `live_url` nur für Konten, die die Druckeradresse sehen dürfen (wie bei `printer/snapshot`). Die Seite (`public/printer.js`, `printerLiveLinkHtml`) fragt höchstens alle 5 Minuten je Drucker (nach einem Fehler nach 1 Minute) und setzt den Knopf in `printerHtml` ein; Kachel und Druckerseite nutzen es gemeinsam.
- Tests: `tests/camera-live-test.mjs` (Route, Rollen), `tests/live-button-edge-test.mjs` (Edge, 375 und 1280 px, hell und dunkel). Datenbank und Leitung App ↔ Pforte unverändert.

## 21.12.2026: AMS-Ansicht: kürzere Leitungen, nichts überlappt

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update, in der Grafik und in der klassischen Ansicht.

### Das ändert sich für dich
- **Leitungen kreuzen sich nicht mehr.** Die Wege von den Fächern zur Weiche und zu den Düsen laufen sauber gebündelt nebeneinander her. Das gilt für AMS, AMS 2 Pro, AMS HT, AMS lite und Creality CFS, mit einer oder zwei Düsen, mit und ohne Filamentweiche.
- **Die Leitungen sind kürzer.** Am PC sind die farbigen Wege im Schnitt gut ein Fünftel kürzer, die grauen Sammelleitungen etwa ein Siebtel.
- **Einheiten stehen nach Düse sortiert.** Am PC (ab etwa 1024 Pixel Breite) stehen die Einheiten der linken Düse links und die der rechten Düse rechts, der Druckkopf in der Mitte. Auf dem Handy stehen sie weiter untereinander, die Einheiten der rechten Düse oben. Bei zwei Düsen ohne Filamentweiche sind nur noch Einheiten derselben Düse zu einem Paar zusammengefasst.
- **Beschriftungen überlappen nicht mehr.** Farbe, Material und Rest stehen untereinander. Ein Kalibrierwert (K) hat eine eigene Zeile. Lange Einheitennamen werden gekürzt, der ganze Name steht als Tooltip dabei.
- **Am Handy passt alles in die Breite**, ohne seitliches Scrollen.

### Für Entwickler
- `public/gfx.js` (einzelne Einheiten, Beschriftung) und neu `public/gfx-ams.js` (Teildatei: Raster, Plan nach Düse, Lage der Stränge, Wege über die Weiche, `gfxAmsType`). `gfxAmsPathGeometry(y, two, sw, cols, split, m)` bekommt `split` (Spalten der linken Düse) und die Maße `m`; der Parameter `far` und `gfxAmsFarLanes` entfallen. Der Strang liegt auf der Seite zum Kopf. Die Wege über die Weiche legt `gfxAmsRoutesViaSwitch` einzeln nach der geringsten Zahl an Kreuzungen und Überlagerungen (`gfxAmsConflicts`).
- `public/ams-graphic.js` (klassische Ansicht) nutzt dieselben Funktionen mit eigenen Maßen (`LV_PATH`); `lvLayoutRows(blocks, fit, twoNoz, sw)`.
- Tests: `tests/unit/ams-routes.test.mjs` (neu; Kreuzungen und Länge am fertigen SVG, `AMS_REPORT=1` gibt die Werte aus, `LH_PUBLIC=<alter public-Ordner>` als Gegenprobe), `tests/unit/ams-grid.test.mjs` (angepasst), `tests/ams-view-edge-test.mjs` (neu, Edge: Textüberlappung, Überlauf, hell/dunkel, 375 und 1280 px; Testseite in `tests/ams-view/`). Datenbank und Leitung App ↔ Pforte unverändert.

- **Interne Aufräumarbeit, für dich ändert sich nichts.** Bedienung, Seiten und Texte bleiben gleich. Der Fragenkatalog der Materialberatung und die Vorschläge in den Wünschen deiner Gäste bleiben erhalten.

## 21.12.2026: Creality K2: Live-Bild sicherer erkennen

### Das musst du tun
- **Nichts.** Die Änderung gilt sofort nach dem Update.

### Das ändert sich für dich
- **Live-Seite des K2 wird besser erkannt.** Bisher blieb bei manchen K2 das rote „Kamera: HTTP 404“ stehen. Layerholm liest jetzt die Seite des Druckers auf Port 8000 gründlicher: die Startseite samt Weiterleitung innerhalb des Druckers und die dort eingebundenen Skripte. Dazu kennt es mehr Kennzeichen. Bei einem K2, K2 Plus oder K2 Pro (Modell oder Name) gilt die Seite auch dann als Live-Seite, wenn sie nur antwortet und das Standbild fehlt. Dann siehst du bei *📷 Kamera testen* den Hinweis und den Knopf *📺 Live-Bild öffnen* statt eines Fehlers.
- **Ein früherer Fehler verschwindet sofort.** Sobald Layerholm die Live-Seite erkannt hat, steht kein Kamerafehler mehr unter *Mehr › Status*, und die Fehlerpause ist weg.
- **Tipp, wenn nichts erkannt wird.** Beim K2 bleibt es dann ein Fehler, aber der Status nennt den Weg zum Bild: „Live-Bild am Drucker: http://<Drucker>:8000/ im Browser öffnen.“ Die Fehlermeldung von *Kamera testen* nennt die echte Adresse, wenn du die Druckeradresse sehen darfst. Mit „Nur ansehen“ und mit API-Schlüsseln steht keine Adresse darin.
- **Diagnose-Aufzeichnung:** Für Creality-Drucker (Anbindung über Moonraker und über den Creality-Anschluss) hält sie jetzt auch fest, was Port 8000 antwortet: Status, Länge, gefundene Kennzeichen und die Pfade der Skripte. Seiteninhalt und Adressen stehen nicht darin. Wenn die Kamera bei dir weiter Fehler zeigt, hilft uns diese Datei, die Ursache zu finden.
- **Bei anderen Druckern ändert sich nichts.**

### Für Entwickler
- `lib/printers/adapters/camera-live.js`: `probeNow` liest `:8000/` (Weiterleitung nur gleicher Ursprung, höchstens 2) und bis zu 5 Skripte desselben Ursprungs (je 256 KB, ohne Weiterleitung), Gesamtfrist 5 s, nur am Drucker selbst (`amPrinter`). Kennzeichen `LIVE_MARKS`. `isK2Family` (Modell, Name, Rechnername). Fund 5 Minuten, Misserfolg 1 Minute gemerkt. `liveOnlyOr` hängt bei der K2-Familie ohne Fund `liveTip` an den Fehler.
- `camera-gate.js`: `live_only` setzt Fehlerzähler, Pause und Fehlertext zurück; der Statustext nennt bei `liveTip` den Tipp mit der Vorlage `<Drucker>` (Status sehen alle Rollen). `routes-printer.js`: die 502-Meldung nennt die Adresse nur für Konten, die die Druckeradresse sehen dürfen.
- Diagnose: Quelle `camera/live-probe` (`status`, `length`, `marks`, `scripts`, `redirects`; `not_checked` bei Druckern am eigenen Rechner), `camera/check` mit `k2_family`. Creality-Anbindung bekommt `rediscover()`.
- Tests: `tests/unit/camera-live-probe.test.mjs` (neu), `tests/camera-live-test.mjs`, `tests/diagnosis-test.mjs`. Datenbank und Leitung App ↔ Pforte unverändert.

## 21.12.2026: Docker: fertiges Abbild und Lizenzliste

### Das musst du tun
- **Nichts**, wenn du Layerholm schon mit Docker betreibst und weiter selbst baust (`docker compose up -d --build`). Das geht unverändert.
- **Neu installieren oder aktualisieren:** Mit Docker holst du jetzt das fertige Abbild mit `docker compose pull` und startest mit `docker compose up -d`. Es gibt das Abbild für Intel/AMD und ARM 64 Bit. Ohne Anmeldung bei GitHub geht das erst, wenn der Inhaber das Paket öffentlich stellt.

### Das ändert sich für dich
- **Fertiges Abbild:** Die Datei `docker-compose.yml` nennt es als Standard. Selbst bauen bleibt als zweiter Weg.
- **Lizenzen im Abbild:** Das Abbild enthält Pakete unter GPL, zum Beispiel clamav, samba-client, ffmpeg, wget und BusyBox. Die Datei `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md` im Abbild nennt jedes Paket mit Version, Lizenz und Quelle. Dort steht auch das schriftliche Angebot, den Quelltext auf Anfrage zu liefern (ein Issue auf GitHub genügt).
- **Home Assistant:** Das Add-on lässt sich über die Repository-Adresse `https://github.com/layerholm/layerholm` installieren. Home Assistant holt dabei dasselbe fertige Abbild und baut nichts auf dem Gerät. Das Paket `layerholm-ha-addon.tar.gz` baut weiter lokal.

### Für Entwickler
- `layerholm/docker-licenses.sh` schreibt beim Bau die Lizenzliste aus der apk-Datenbank und bricht ab, wenn sie nicht zu `apk list --installed` passt.
- Abbild: `ghcr.io/layerholm/layerholm`. Workflow `docker-image.yml`: Release-Tag `v*` baut aus `layerholm-paket/` (Inhalt wie das Paket, mit `scale-kit/`) und schiebt `<Nummer>` und `latest`; der Handstart baut nur. Danach `version` in `homeassistant/layerholm/config.yaml` auf die Nummer setzen (`image` ohne Tag, Home Assistant zieht den Tag `version`).

## 21.12.2026: Einrichtungscode sperrt nicht mehr alle aus, klarere Rückfrage beim Löschen unverschlüsselter Sicherungen, Waage ordnet Chips zu

### Das musst du tun
- **Nichts.** Alle Änderungen gelten sofort nach dem Update.

### Das ändert sich für dich
- **Einrichtungscode:** Bisher konnte jemand mit vielen falschen Eingaben von außen die Ersteinrichtung für alle sperren. Jetzt bremst die App nur noch das Gerät, von dem die falschen Codes kommen. Von deinem eigenen Gerät aus kommst du mit dem richtigen Code weiter in die Einrichtung.
- **Unverschlüsselte Pakete löschen:** Die Rückfrage nennt jetzt, wie viele Dateien gelöscht werden und welcher Art sie sind (Tagessicherungen, Medienpakete, Stände vor dem Zurückspielen oder Zurücksetzen). Ein Stand vor dem Zurückspielen oder Zurücksetzen, der jünger als 7 Tage ist, bleibt erhalten. So hast du den Weg zurück, bis du sicher bist.
- **Waage:** Wählst du an der Waage eine Rolle und liegt ein Chip oder Deckel auf, der noch zu keiner Rolle gehört, ordnet die App ihn dieser Rolle zu. Beim nächsten Auflegen kennt die Waage ihn. Es gelten dieselben Prüfungen wie bei „Deckel zuordnen“ in der App. Gehört der Chip oder Deckel schon einer anderen Rolle, hängt die App nichts um, und die Waage zeigt „gehört zu …“. Das gilt nur mit eingeschalteter erweiterter Waage (Stufe 2).
- **Meldungen in der Ruhezeit:** Ein Test belegt jetzt, dass eine gesammelte Meldung erst nach dem erfolgreichen Senden verschwindet. Scheitert das Senden, versucht die App es beim nächsten Lauf erneut, ohne doppelte Meldung. Am Verhalten ändert sich nichts.

### Für Entwickler
- `lib/auth/setup-code.js`: `requireCode` prüft zuerst den Code, danach erst die Sperren. Tests: `tests/unit/setup-code.test.mjs`.
- `lib/backup/plain-packages.js`: `kinds` in der Übersicht, `YOUNG_BEFORE_DAYS`. Rückfrage in `public/backup.js` (`backupPlainQuestion`). Tests: `tests/plain-packages-test.mjs`, `tests/plain-packages-edge-test.mjs`.
- `lib/scale/scale-lid.js` (neu), eingehängt in `scale-measurement.js`; Antwort `assigned: true`. Test: `tests/scale-lid-test.mjs`. Die Firmware bleibt unverändert.
- Test für die Warteschlange der Ruhezeit: `tests/unit/mail-additional.test.mjs`. Datenbank und Leitung App ↔ Pforte unverändert.

## 21.12.2026: Weitere Feldnamen englisch

### Das musst du tun
- **Nichts.** Die alten Namen funktionieren weiter und werden unter *Mehr › Status › Alte Namen* gezählt.
- **Wenn du Skripte hast:** Neu sind `period` statt `zeitraum` (bei `costs`, `insights`, `stats`, `printplus/overview`), `ai_unredacted`, `liability_confirmed`, `devices`, `confirmation` und `with_linked`. Die Antworten tragen nur noch die neuen Namen, zum Beispiel `certificate`, `issuer` und `amount`.
- **Telegram:** Die Befehle bleiben deutsch (`/hilfe`, `/bestand` und so weiter).

## 18.12.2026: Neue Namen für Skripte: Aufräumliste, Update-Prüfung, Verschlüsselungsstatus

### Das musst du tun
- **Nichts**, wenn du die App nur im Browser benutzt. Beim ersten Start stellt die App die Update-Prüfung auf englische Namen um (Datenbank, Namensstand 12). Die Leitung zwischen App und Gast-Pforte bleibt gleich.
- **Wenn du Skripte oder Lesezeichen hast:** Die Aufräumliste (`/api/storage/files?kind=…`) kennt die Arten `timelapse`, `photos`, `archive`, `printfiles` und `queue`. Die alten Namen (`zeitraffer`, `fotos`, `archiv`, `druckdateien`, `warteschlange`) gehen weiter. Beim Download der Fach-Schilder heißen die Felder jetzt `placement` und `fit_class`, die alten `lage` und `passung` gehen weiter.
- **Wenn du die Antworten der Verschlüsselung der Sicherung liest:** `state` meldet jetzt `active`, `off`, `open` oder `broken` statt `aktiv`, `aus`, `offen`, `defekt`.

### Geändert
- Die Update-Prüfung merkt sich ihren Stand unter englischen Namen. Der Rückweg auf die vorige Fassung (`install.sh --rollback`) stellt die alten Namen wieder her, die Datenbank geht dabei nicht verloren.

### Für Entwickler
- NAMES_VERSION 12: Einstellung `update_stand` → `update_state`, Felder `geprueft_ms`, `geprueft`, `fehler` → `checked_ms`, `checked_at`, `error` (`lib/db/values-json.js`). Test gegen die echte vorige Fassung: `tests/rollback-appspeicher-real-old-test.mjs`.
- `lib/auth/backup-key.js` hat englische Methoden (`active`, `setup`, `check`, `switchOff`, `codeSet`, `codeNew`), `lib/backup/encryption-api.js` entfällt. Die Arten der Aufräumliste stehen in `lib/core/cleanup.js` (`LEGACY_KINDS` nimmt die alten an), `bild` heißt intern `image`.
- Bleibt deutsch: `installation.json` (`daten`, `bibliothek`; die Windows-Skripte schreiben und lesen sie), Pforten-Zähler `bild:<Kennung>`.

## 18.12.2026: KI-Werkzeuge und Home-Assistant-Sensoren mit englischen Namen

### Das musst du tun
- **Nichts, solange du die KI-Schnittstelle (MCP) und Home Assistant nicht nutzt.**
- **Nutzt du eine Automation, die ein Attribut eines Layerholm-Sensors liest, oder ein Skript, das MCP-Antworten auswertet?** Dann musst du jetzt nichts ändern. Alte Namen gelten bis zur übernächsten Fassung. Stell deine Automationen bis dahin auf die neuen Namen um.

### Das ändert sich für dich
- **KI-Werkzeuge (MCP):** Die Felder der Antworten und der Eingaben heißen jetzt englisch, zum Beispiel `manufacturer` statt `hersteller`, `spools` statt `rollen`, `count` statt `anzahl`, `include_empty` statt `auch_leere`. Die Antwort enthält für eine Übergangszeit beide Namen. Alte Eingaben (`suche`, `auch_leere`, `hersteller`, `farbe`, `anzahl`, `wunsch`) nimmt Layerholm weiter an. Gibst du alt und neu zugleich an, gilt der neue Name. Unter *Mehr › Status › Alte Namen* siehst du, ob noch jemand die alten Eingaben benutzt.
- **Home Assistant:** Die Attribute der Sensoren heißen jetzt englisch, zum Beispiel `opened` statt `angebrochen`, `tasks` statt `aufgaben`, `spool_id` statt `rolle_id`, `receipts_last` statt `belege_zuletzt`. Die alten Attribute stehen daneben. Die Namen der Sensoren selbst (`lager_rollen`, `speicher_frei` und so weiter) bleiben gleich, damit deine Verläufe und Karten bestehen bleiben.
- Die Werkzeugnamen und alle Texte bleiben deutsch.

### Für Entwickler
- `lib/util/old-names.js` hängt alte Namen an Antworten (`addOldNames`) und rechnet alte Eingaben um (`takeOldArgs`); die Tabellen stehen in `lib/ai/mcp.js` und `lib/core/extra-modules.js` als Zeichenketten (neu → alt). Test: `tests/unit/mcp-names-legacy.test.mjs`, `tests/extra-fields-interface-test.mjs`, `tests/receipt-archive-test.mjs`.
- Klasse `mcp-ha` aus `tools/german-props-keep.tsv` bis auf vier Namen geleert (`datum`, `hersteller`, `modell`, `preis` stehen noch in Dateien anderer Klassen). Tests: 5 Namen, die nur dort vorkamen, englisch.
- Datenbank und Leitung App ↔ Pforte unverändert.

## 18.12.2026: Gast-Pforte: nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Die App verhält sich gleich. Die Leitung zwischen App und Gast-Pforte sendet Byte für Byte dasselbe wie vorher. Eine alte Pforte läuft mit der neuen App und umgekehrt, App und Pforte lassen sich einzeln aktualisieren. Datenbank und gespeicherte Werte sind unverändert, ein Rückweg braucht keinen Zwischenschritt.

### Für Entwickler
- **13 Namen der Leitung innen englisch** (die Leitung übersetzt wie bei S1 bis S4 in `INTERNAL_ENGLISH`): `befehl_id` → `command_id`, `bis_seq` → `until_seq`, `quittiert` → `acknowledged`, `aelteste_offen` → `oldest_open`, `fassung` → `edition`, `rev_erwartet` → `expected_rev`, `nachr_gast_bis` → `guest_messages_until`, `nachricht_id` → `message_row_id`, `nachrichten_gast` → `guest_messages`, `nachrichten_werkstatt_app` → `workshop_messages_app`, `pforte_protokoll` → `gateway_protocol`, `pforte_version` → `gateway_version`, `notfall` → `emergency`. Gespeicherte Ereignisse der Pforte behalten die deutschen Schlüssel (`keysToWire9` beim Schreiben).
- Bewusst offen: Katalog und Vorschlag (gespeichert), mehrdeutige Wörter (`art`, `von`, `zeit`, `offen`, `hinweis`, `grund`), Telegram-Befehlswörter.

## 18.12.2026: Waage selbst bauen jetzt in der App

### Das musst du tun
- **Nichts.** Die App verhält sich sonst gleich. Datenbank, gespeicherte Werte und die Leitung zwischen App und Gast-Pforte sind unverändert, ein Rückweg braucht keinen Zwischenschritt.

### Neu
- **Waage selbst bauen:** Unter *Mehr › Waage selbst bauen* und unter *Einstellungen › Waage selbst bauen* findest du jetzt alles zum Nachbau an einer Stelle. Oben steht der ehrliche Stand (die Nachbau-Fassung ist noch nicht an einem echten Gerät geprüft). Darunter lesen sich Stückliste mit Kauflinks, Bauschritte und Prüfwerte direkt in der App. Renderbilder zeigen die Teile.
- **Downloads:** Knöpfe laden die vier Druckteile (Korpus, Blende, Teller, Abdeckring) als druckfertige 3MF und als STL, den Lötplan als PDF und die Firmware. Ein Hinweis erklärt `secrets.yaml`: Du kopierst die Vorlage und füllst sie selbst aus, die App liefert diese Datei nie.
- Der Bereich ist immer da, auch wenn die Funktion Waage noch aus ist, denn du baust die Waage ja vorher. Alle angemeldeten Konten sehen ihn, auch „Nur ansehen“.
- Die Dateien gehören jetzt zum Release-Paket, zum Home-Assistant-Add-on, zum Windows-Setup und zum Docker-Bau aus dem Paket. Bei einem Docker-Bau direkt aus dem Klon fehlen sie; die Seite führt dann zum Ordner im Repository.
- Handbuch, Kapitel 26: sagt jetzt, wo das in der App steht.

### Für Entwickler
- Eine Quelle: `scale/`. Die feste Dateiliste steht in `layerholm/lib/scale/scale-kit.js`; `tools/package-contents.mjs` kopiert genau diese Dateien nach `scale-kit/` in jedes Paket (`scaleKitFiles`), nie `secrets.yaml` oder Tests. `install.sh` tauscht `scale-kit` beim Update mit, das Dockerfile kopiert es (`COPY LICENSE scale-kit* ./scale-kit/`, damit der Klon-Bau nicht bricht).
- Route `GET /api/scale-kit` (Liste) und `GET /api/scale-kit/<Kennung>[?view=1]`: nur Kennungen der Liste, sonst 404; andere Methoden 405; nicht an die Funktion `scale` gebunden. Seite `#waagebau` in `public/scale-kit.js` mit eigenem Markdown-Leser, der alles maskiert.
- Tests: `tests/unit/scale-kit.test.mjs`, `tests/scale-kit-test.mjs`, `tests/scale-kit-edge-test.mjs`.

## 18.12.2026: API-Antworten mit englischen Feldnamen (Zeitraum, Speicher)

### Das musst du tun
- **Nichts.** Die App sieht gleich aus und verhält sich gleich. Datenbank, gespeicherte Werte und die Leitung zwischen App und Gast-Pforte sind unverändert, ein Rückweg braucht keinen Zwischenschritt. Wer die API mit eigenen Skripten oder einem API-Schlüssel liest, findet in den Antworten der Auswertungen und der Speicheranzeige neue Feldnamen (Tabelle unten). Anfragen mit dem alten Namen von `trotzdem` gelten weiter.

### Für Entwickler
- **Zeitraum-Objekt** (`zeitraum` in Übersicht, Druckstatistik, Kosten): `bis` → `until`, `alles` → `all`, `laenge` → `dateChars`, `jahre` → `years`. Der Name `zeitraum` und die Adresse `?zeitraum=` bleiben.
- **Speicheranzeige** (`parts` und `freed`): `datenbank` → `database`, `archiv` → `archive`, `bibliothek` → `library`, `warteschlange` → `queue`, `fotos` → `photos`, `kaufbelege` → `purchase_receipts`, `druckdateien` → `printfiles`, `zeitraffer` → `timelapse`. Der Wert `kind` bei `storage/files` heißt wie bisher (Wert, kein Feld).
- **Anfragefeld** `trotzdem` → `anyway` (Wunsch-Datei in die Bibliothek, Datei, Vorschau und 3D-Netz öffnen), Alias dauerhaft in `field-aliases.tsv`.
- **Intern:** `senden` → `dispatch` (Sender zur Pforte) und `permitted` (Meldebremse), Prüfarten der Tabellen `menge`/`betrag`/`betrag0` → `quantity`/`amount`/`amount_nonneg`. Offene Namen Produktion 99 → 89, Tests 451 → 448.
- Bewusst offen (Leitung, Gast-Kante, MCP, gespeichert).

## 18.12.2026: Interne Aufräumarbeit, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Die App verhält sich gleich. Datenbank, gespeicherte Werte und die Leitung zwischen App und Gast-Pforte sind unverändert, ein Rückweg braucht keinen Zwischenschritt.

### Für Entwickler
- **16 weitere interne Eigenschaftsnamen englisch** (offene Namen Produktion 110 → 99, Tests 453 → 451): breite/hoehe → width/height (Foto-Prüfung), einmal → once (Abholer), weiter → more, heute → today, unbekannt → unknown, jetzt → now (Signatur, Optionen), fertig → done / afterPage, lesen/schreiben/speichern → read/write/save (Foto- und Sicherheitsablage, Wunsch-Sync), melden → report, verbunden/geschlossen → connected/closed (Kamera-Vermittler), platz/zustand → place/state (Speicher, Aufträge).
- Bewusst offen (API, Leitung, Speicher, URL).

## 18.12.2026: Gast-Pforte mit englischen Namen im Inneren

### Das musst du tun
- **Nichts.** Für Gäste und für dich sieht alles gleich aus. Die Gast-Seiten, die schon im Browser offen sind (auch von vor diesem Update), laufen mit der neuen Pforte weiter, eine alte App läuft mit der neuen Pforte und umgekehrt. Die Datenbank und gespeicherte Werte sind unverändert, ein Rückweg auf die vorige Fassung braucht keinen Zwischenschritt.

### Für Entwickler
- **25 interne Namen hinter der Gast-Schnittstelle englisch** (Wünsche, Konten, Dateien der Pforte): `zweck` → `purpose`, `wunsch_bis` → `wanted_by`, `aenderbar` → `changeable`, `antwort_erwartet` → `answer_expected`, `abhol_hinweis` → `pickup_note`, `aussen` → `outside`, `geheimnis` → `secret`, `code_noetig` → `code_needed`, `gesperrt` (Methode der Bremse) → `isBlocked` u. a. (Liste: `SERVICE_ENGLISH` in `gateway/lib/guest-names.js`).
- **Die Leitung hat sich nicht geändert.** Gast-Seiten bekommen dieselben Schlüssel wie vorher (mit Kopf `X-Guest-Dialect: en` englisch, ohne Kopf deutsch), die Sync-Leitung zwischen App und Pforte bleibt Byte für Byte gleich. `bodyService` übersetzt Anfragekörper beider Schreibweisen auf das, was die Dienste lesen.
- Tests: `tests/gateway-guest-names-real-old-legacy-test.mjs` (das echte Release v2026.12.17 gegen die neue Pforte, beide Dialekte, Schlüssel jeder Antwort gleich, Gegenproben), `tests/sync-protocol-gastnamen-test.mjs` (vier Paare App/Pforte alt/neu und Wechsel im Betrieb), `tests/unit/gastnamen.test.mjs`. Stände: offene Namen Produktion 135 → 110, Tests 455 → 453.

## 18.12.2026: Wunsch-Antworten mit englischen Feldnamen

### Das musst du tun
- **Nichts.** Die App sieht und verhält sich gleich. Datenbank, gespeicherte Werte und die Leitung zwischen App und Gast-Pforte sind unverändert, ein Rückweg auf die vorige Fassung braucht keinen Zwischenschritt. Nur ein Browser-Fenster, das schon vor dem Update offen war, lädst du einmal neu.

### Für Entwickler
- **Neun Feldnamen der Wünsche englisch** (nur App-API und App-Browser, `wishPublic` und `wishes/options` laufen nicht über die Pforte): `farb_vorschlag` → `color_suggestion`, `im_lager` → `in_stock`, `vorschlaege` → `suggestions`, `kein_passendes` → `none_fitting`, `neu_nachrichten` → `unread_messages`, `termin_pruefung` → `appointment_check`, `zweck_text` → `purpose_text`, `projekt_material` → `project_material`, Anfragefeld `fertig_bis` → `done_by` (`POST wishes/<id>/appointment`).
- Die Antworten tragen nur die neuen Namen. Das alte Anfragefeld `fertig_bis` gilt weiter (`lib/http/field-aliases.tsv`, Block `wunschfelder`). Die Fehlermeldung bei fehlendem Datum heißt jetzt „Termin fehlt“.
- Tests: `tests/unit/wishfields.test.mjs` (Alias, keine alten Namen in Server, Browser und Pforte), Prüfung des alten Feldnamens in `tests/wish-appointments-test.mjs`. Stände: offene Namen Produktion 144 → 135, Browser 62 → 53, Tests 463 → 456.

## 18.12.2026: Arten im Löschprotokoll und Hinweis-Zähler der Pforte englisch gespeichert

### Das musst du tun
- **Nichts.** Das Löschprotokoll unter *Gäste › Fristen* und die Seite mit allen Einträgen sehen aus wie vorher: Art, Konto, Pforte, App, Löschliste, alles deutsch. Die Suche findet alte und neue Einträge. Gespeichert sind die Arten jetzt englisch.
- **Update und Rückweg.** Beim ersten Start nach dem Update stellt die App die Arten im Löschprotokoll und in der Warteschlange der offenen Löschungen um, die Pforte die Zähler ihrer Hinweise (Anmeldebremse, Virenscan). Mit `install.sh --rollback` und `rollback-windows.ps1` gehen beide Seiten wieder auf die deutschen Wörter zurück, nichts geht verloren. Zeilen und Zähler bleiben erhalten.
- **Wer das Protokoll der Pforte mit eigenen Filtern liest** (Journal, `docker logs`, Add-on-Protokoll): die Wörter am Zeilenanfang sind jetzt englisch, z. B. `login_ok` statt `anmeldung_ok`. Die Liste steht in der INSTALLATION.md unter „Fehlersuche Pforte“.

### Für Entwickler
- **Datenbank der App (NAMES_VERSION 11):** `gateway_deletion.kind` und `gateway_deletion_log.kind`: `admin_konto` → `admin_account`, `selbst` → `self`, `abgelaufen` → `expired`, `liste` → `list`, `verwaist` → `orphaned`, `app_gaeste` → `app_guests`, `alte_wuensche` → `old_wishes` (`admin` bleibt). Eintrag in `VALUE_RENAMES` und `VALUE_SINCE` (`lib/db/values-migration.js`), also gelten Umstieg beim Start, `--values-back`, Zurückspielen alter Sicherungen und Papierkorb wie bei den früheren Werten. Die Anzeige (`PN_KINDS` in `public/gateway-rebuild.js`) kennt neue und alte Wörter.
- **Datenbank der Pforte (`VALUES_VERSION` 1, Schema bleibt 6):** `quota.key` der Art `hint`: `bremse`, `scan_fehler`, `bremse_konto`, `viel_abruf` → `throttle`, `scan_error`, `throttle_account`, `heavy_fetch` (`virus` bleibt). Neu `gateway/lib/db-values.js`: Umstieg bei jedem Start (zählt Werte, nicht Versionen; Zähler desselben Tags unter beiden Schlüsseln werden addiert), Rückweg über `--names-back-for` (die Pforte liest `VALUES_VERSION` der vorigen Fassung, ohne die Konstante gehen die Zähler zurück) und `--names-back`.
- **Log-Wörter der Pforte** (`log('account_created')` und 21 weitere in `gateway/lib/*`): englisch, `ip_log.kind` bekommt sie ohne Übersetzung (die Tabelle `VALUES.ipKind` dient nur noch dem Umstieg von Schema 5).
- **Leitung unverändert:** Die Art der Löschung geht nicht über die Leitung (`self` und `expired` sind Felder der Ereignisse und stehen in `INTERNAL_ENGLISH`). Eine alte Gegenseite (ed597c97) arbeitet ohne Übersetzung weiter.
- Tests: `tests/unit/logarten.test.mjs`, `tests/rollback-logarten-real-old-test.mjs` (echte vorige App), `tests/gateway-hints-real-old-test.mjs` (echte vorige Pforte), `tests/sync-protocol-logarten-test.mjs` (vier Paare und Wechsel im Betrieb). Ohne die Änderung rot.

## 18.12.2026: Weitere interne Aufräumarbeit, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Die App verhält sich gleich. Datenbank, gespeicherte Werte und die Leitung zwischen App und Gast-Pforte sind unverändert, ein Rückweg auf die vorige Fassung braucht keinen Zwischenschritt.

### Für Entwickler
- **66 interne Eigenschaftsnamen englisch (Produktion)** (`tools/german-props-keep.tsv`: offene Namen Produktion 210 → 144, Browser 63 → 62, Tests 508 → 463). Beispiele: `befehl` → `runCommand`, `ereignis` → `event`, `schluesselDatei` → `keyFile`, `quittung` → `receipt`, `koerper`/`methode` → `payload`/`httpMethod` (Signatur-Optionen), `loeschen` → `purge`, `routen` → `routes`, `spaet` → `late` (Kern-Gruppe).
- **Vorgehen:** Umbenennen nur dort, wo der Name innen bleibt (Optionen, Rückgabewerte, Fabrikschlüssel). JSDoc-Typen und Typdefinitionen zogen mit. Namen, die auf der Leitung, in der Auskunft nach Art. 15, in Hash-Routen oder in gespeicherten Daten vorkommen, blieben: `pfad`, `kapsel`, `einstellungen`, `druckstatistik`, `loeschliste`, `zubehoer`, `uebergeben`, `datenschutzerklaerung`, `groesse_in_byte`.
- **Noch offen (Rest der 212):** 56 Server-Felder (brauchen Alias und Browser-Umstellung), 25 Schlüssel hinter `guest-names.js` (brauchen Übersetzung für Gast-Seiten vor dem Update und `INTERNAL_ENGLISH`), und der Rest der internen Namen, die auf der Leitung oder in Auskünften liegen. Stände: `german-props-state.json` gesenkt.

## 18.12.2026: Kamera nur als Live-Video (Creality K2) verständlich melden

### Das ändert sich für dich
- **Kein rotes „Kamera: HTTP 404“ mehr beim Creality K2 und K2 Plus.** Diese Drucker senden ihr Bild mit der Original-Firmware nur als Live-Video, nicht als Standbild. Layerholm kann daraus kein Bild holen. Unter *Einstellungen › Drucker & AMS* zeigt *📷 Kamera testen* jetzt den Hinweis „Dieser Drucker sendet sein Kamerabild nur als Live-Video“ und den Knopf *📺 Live-Bild öffnen*. Der Knopf öffnet die Seite des Druckers in einem neuen Tab. Du siehst ihn nur, wenn du die Druckeradresse sehen darfst. Dein Browser muss im selben Netz sein wie der Drucker.
- **Der Hinweis löst keine Fehlerpause aus** und steht nicht mehr als Kamerafehler unter *Mehr › Status*.
- **Bei anderen Druckern ändert sich nichts.** Mit Community-Firmware (z. B. OpenKlipper) oder einer Kameraliste mit Bild-Adresse kommt das Bild wie bisher.
- **Diagnose-Aufzeichnung:** Sie enthält jetzt die Kameraliste des Druckers und das Ergebnis der Kameraprüfung (Statuscode und Art: mjpeg, webrtc oder none, ohne Adresse). Dann sehen wir beim nächsten Mal, was der Drucker anbietet.

### Für Entwickler
- Neu `lib/printers/adapters/camera-live.js`: `liveVideoUrl(base)` prüft mit einem GET auf `:8000/` (nur am Drucker selbst, gleiche Regel wie `cameraImageAmPrinter`, 3 s, 64 KB, Ergebnis 5 Minuten gemerkt), ob die Seite `webrtc_local` enthält. `LiveOnlyError` (kind `live_only`) kommt aus `snapshot()` in `moonraker.js` und `creality.js`, wenn der Drucker antwortet (HTTP-Fehler, kein Bild), aber keine Standbild-Adresse hat. Kein WebRTC im Server, keine neuen Abhängigkeiten. Kein Funktionsschalter: Es ist ein einziger lesender GET im Fehlerfall, sonst ändert sich nichts.
- `camera-gate.js`: `live_only` zählt nicht als Fehler (kein Zähler, keine Pause, kein Log) und wird 5 Minuten gemerkt. `GET printer/snapshot` antwortet dann mit 409 `{ error, live_only: true, live_url? }`; `live_url` nur für Konten, die die Druckeradresse sehen dürfen (nicht „Nur ansehen“, nicht API-Schlüssel).
- Diagnose (Moonraker): `rediscover()` löst zusätzlich `cameraCheck()` aus; die Aufzeichnung enthält `/server/webcams/list` und die Quelle `camera/check` mit `{ kind, status }`.
- Tests: `tests/camera-live-test.mjs` (mit Vorlader `tests/camera-live-fake.mjs`, Drucker-Attrappen im Testnetz 192.0.2.x) und zwei Prüfungen in `tests/diagnosis-test.mjs`. Ohne die Änderung rot.

## 18.12.2026: Windows-Setup duzt durchgehend

### Das ändert sich für dich
- **Alle Seiten des Windows-Setups sprechen dich mit „du“ an.** Bisher stand dort teils „auf Ihrem Computer“ und „Klicken Sie“, teils „du“. Jetzt duzt das Setup auf jeder Seite: Lizenz, Zielordner, Aufgaben, Bereit, Installation, Fertig, Deinstallation sowie bei den Rückfragen und Fehlermeldungen, zum Beispiel beim Beenden des Setups.

### Für Entwickler
- `tools/windows/layerholm.iss`: neuer Block `[Messages]` mit den Texten in Du-Form (Sprachkürzel `de.`). Er überschreibt die Standardtexte aus `compiler:Languages\German.isl`; die Sprachdatei selbst bleibt unverändert.
- Test `unit/windows-setup`: keine Sie-Formen im Block, alle Seiten und Rückfragen des Ablaufs sind abgedeckt, Platzhalter bleiben. Ohne die Änderung rot.

## 18.12.2026: Interne Aufräumarbeit im Quelltext, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Die App verhält sich gleich. Geändert sind nur Namen im Quelltext.

### Für Entwickler
- **Funktionen, Konstanten und lokale Variablen englisch** (`tools/german-names.mjs`: 493 → 7 Deklarationen, Server 193+55+12 → 3, Browser 84+8 → 0, Tools 23 → 1, Tests 118 → 3). Die Wortliste kennt seit Paket Z auch kurze Stämme wie `je`, `laenge`, `ist`, `zu`, `gueltig`, `passung`. Beispiele: `MS_JE_SEC` → `MS_PER_SEC`, `istEncrypted` → `isEncrypted`, `zubUi` → `accUi` (Präfix `acc` in `public/accessories.js`), `printerArtH2` → `printerTypeH2`, `renderRechner` → `renderCalculator`, `createWhatKostet` → `createWhatCosts`.
- **Vorgehen:** Umbenennen mit eigenem Werkzeug nur dort, wo der Name eine Variable ist. Felder, Schlüssel und Eigenschaften (`x.art`, `{ art: … }`) blieben unberührt. Wo ein Name zugleich Eigenschaft einer geteilten Form ist (Kurzschreibweise `{ passung }`), blieb er stehen.
- **Bleibt deutsch (7 Namen), weil sie zugleich Feldnamen sind:** `passung` (Option der Etiketten und Halter, URL-Parameter), `rangliste` (Ergebnisfeld der Materialberatung, `shared/material-choice.js` mit Kopie in der Pforte), `lage` (Option von `clamp`), `bild` (Methode des Pforten-Clients), `magie` (Schlüssel in `tools/code-state.json`).
- Mitgezogen: `tools/code-exceptions.json` und `tools/code-state.json` (Funktionsnamen), Namen in Doku (`docs/architecture.md`, `docs/checklists.md`, `docs/tests-and-checks.md`), Zeichenketten in Tests, die Quelltext lesen. Der alte Rückweg-Test `rollback-values-real-old-test` schreibt `istEncrypted` im alten Werkzeug auf `isEncrypted` um.
- Stände gesenkt: `german-names-state.json` 401/84/8 → 7/0/0, `german-props-state.json` (Produktion 1193 → 1192 Stellen, Tests 508 → 502 Namen).

## 18.12.2026: Gast-Pforte: Abgleich mit der App innen aufgeräumt, nichts ändert sich für dich

### Das ändert sich für dich
- **Nichts, was du siehst.** App und Gast-Pforte dürfen weiter einzeln aktualisiert werden. Eine ältere Pforte (Stand 17.12.) und eine ältere App sprechen mit der neuen Fassung wie bisher. Es steht keine Migration an und es gibt nichts, was du beim Update tun musst. Der Rückweg auf die vorige Fassung funktioniert ohne Zusatzschritt.

### Für Entwickler
- Die vierzehn Befehle der App an die Pforte (`account_create_invitation`, `account_block`, `settings_set` und so weiter, Tabelle `COMMANDS` in `shared/sync-names.js`) heißen jetzt in der App und in der Pforte durchgehend englisch: die Methoden in `gateway/lib/commands.js` und `emergency.js`, die Aufrufe in `lib/gateway/*`. Die Ereignisarten und alle Zustandswerte waren innen schon englisch (englische Pforten-Datenbank seit Schema 6).
- Leitung unverändert: Protokoll 10 trägt dieselben Namen wie bisher, Protokoll 9 trägt weiter die deutschen (`commandToWire9`, `commandFromWire9` in `shared/sync-names.js`, Kopie in `gateway/lib/`). Der Übersetzer an der Grenze (`gateway/lib/sync-dialect.js`, `createWire` in `gateway-client.js`) stellt den Namen um. Ein Name aus dem anderen Dialekt ist kein Befehl (400). Darum gibt es keinen neuen Dialekt und keine neue Protokollnummer.
- Datenbank: nichts gespeichert hat einen Befehlsnamen (die Ereignisart in `events.kind` ist seit Schema 6 englisch), also keine `NAMES_VERSION` und kein Rückweg-Schritt.
- Tests: `unit/sync-names-s4` (fünf neue), `sync-protocol-s4-test` (vier Paare und Tausch im Betrieb gegen d798786c mit echten Prozessen, jedes Paar muss alle zwölf Befehle der App senden), `sync-protocol-s4-counter-test` (zwei falsche Namen in der App machen die Schritte rot). `unit/sync-names` und `unit/sync-dialect` angepasst.

## 18.12.2026: Handbuch ergänzt, Status zählt alte Felder beim Lesen

### Das ändert sich für dich
- **Handbuch und Installationsheft.** Neu beschrieben sind die Zeitzone (*Einstellungen › System*), die Warteschlange für Meldungen, die sich nicht senden lassen, der Einrichtungscode, der sich nicht mehr von einem fremden Gerät sperren lässt, und die Seite *Bereit zur Installation* im Windows-Setup. Die PDFs im Paket sind neu gebaut.
- **Status.** Unter *Mehr › Status › Alte Namen* steht jetzt auch, wenn die App alte Felder aus gespeicherten Daten liest: die deutschen Felder der Sicherungs-Verschlüsselung (nach einer Rückkehr zu einer älteren Fassung) und den alten Namen im Kopf eines Sicherungspakets. Du musst nichts tun, die Zeile zeigt nur, ob die alten Namen noch gebraucht werden.

### Für Entwickler
- `lib/core/legacy-use.js`: neue Art `read` (`legacyUseReport().read`). `encryptionRead` in `lib/auth/backup-setting.js` zählt, wenn die deutschen Felder gelten; Start und Rückweg lesen über `encryptionParse` ohne zu zählen, sie stehen schon unter den umgestellten Werten. `packageKind` in `lib/core/package-info.js` zählt `art`. `public/status.js` zeigt die Zeile.
- Tests: `unit/legacy-blocks` (zwei neue, ohne die Änderung rot).

## 18.12.2026: Windows-Setup: lesbare Bereit-Seite, Einrichtungscode nur bei Bedarf

### Das ändert sich für dich
- **Seite „Bereit zur Installation“ ohne Abschneiden.** Lange Ordnernamen brechen jetzt um, du musst nicht mehr waagerecht scrollen. Jeder Pfad steht in einer eigenen Zeile, die kurzen Angaben (Port, Zugriff, Erreichbarkeit) stehen hinter ihrem Namen. Alles passt ohne Scrollen auf die Seite, auch mit Gast-Pforte und Desktop-Verknüpfung. Neu auf der Seite: der Datenordner der Gast-Pforte.
- **Letzte Seite nennt die Datenordner.** Das Setup zeigt dort den Datenordner von Layerholm und, wenn du die Gast-Pforte eingerichtet hast, auch deren Datenordner.
- **Einrichtungscode nur, wenn du ihn brauchst.** Das Setup fragt die laufende App, ob schon ein Konto besteht. Bei einem Update mit Konto steht auf der letzten Seite nichts mehr zum Einrichtungscode. Bisher konnte dort eine Zeile stehen, die nicht passte. Ohne Konto zeigt das Setup den Code wie gewohnt.
- **Deinstallieren räumt den Programmordner auf.** Nach der Deinstallation blieb der leere Ordner `C:\Program Files\Layerholm` liegen. Er verschwindet jetzt wenige Sekunden später. Deine Daten im Datenordner bleiben, wie bisher.
- **Setup-Texte ohne Gedankenstriche.** Das gilt für die Seiten, die Meldungen und die Beschreibungen der Dienste. Zwei Einträge im Startmenü heißen jetzt „Layerholm Bibliothek (Modelle)“ und „Layerholm Vorige Fassung wiederherstellen“. Das Update entfernt die alten Einträge.

### Für Entwickler
- `tools/windows/layerholm.iss`: `WizardForm.ReadyMemo` mit `WordWrap` und senkrechtem Bildlauf; `ReadySettings` und `UpdateReadyMemo` liegen hinter dem Pforten-Abschnitt (sie brauchen `GatewayChosen` und `GetGatewayDir`) und bauen die Aufgaben selbst, `MemoTasksInfo` entfällt. Die Fertigseite ist in `AddFinishedFolders`, `AppAccountState` (fragt `/api/auth/state`, Rückgabe 10 Konto, 11 kein Konto mit Code, 12 kein Konto ohne Code, 0 keine Antwort), `AddCodeText`, `AddCodeField` und `PlaceRunList` aufgeteilt. `PlaceRunList` schiebt die Liste „im Browser öffnen“ in jedem Fall unter den Text (sonst deckte der neue Text sie zu). `[InstallDelete]` entfernt die zwei alten `.lnk`-Dateien. Beim Deinstallieren startet `CurUninstallStepChanged` ein abgetrenntes `rd` auf `{app}` (löscht nur leere Ordner).
- Befund „Update zeigt Code“: kein Fehler der App. Die App legt `setup-code.txt` nur bei null Konten an (`unit/setup-code`, neuer Test für Start mit Konto). Die Test-VM hatte nie ein Konto. Die Abfrage von `/api/auth/state` schützt zusätzlich gegen eine liegen gebliebene Datei.
- Tests: `unit/windows-setup` (neun neue oder angepasste, auf dem Stand 82be46d4 zehn rot), `unit/setup-code` (ein neuer). Die PDFs der Hefte sind nicht neu gebaut.

## 18.12.2026: Unit-Tests laufen unter Linux grün

### Für Entwickler
- `unit/time-zone`: Der Test zum SQLite-Modifier `'localtime'` nahm an, er ignoriere `TZ`. Das gilt nur unter Windows; unter Linux folgt er `process.env.TZ`, das `setTimeZone` setzt. Der Test prüft jetzt je System die wahre Aussage. Die Regel bleibt: Der Code nutzt `'localtime'` nicht (nur der Rückfall der Trigger ohne Zeile `time_zone_offset`; unter Linux rechnet er dann sogar mit der App-Zone, unter Windows mit der des Systems). Die Suche nach `'localtime'` prüft jetzt auch `gateway/lib`.
- `unit/http-limits` (sicher2-F5): Unter Docker gilt 127.0.0.1 als „außen“ (`/.dockerenv`). Die Pforte lehnte die halbe Anmeldung sofort ab (403, unverschlüsselt), und der Test las die Antwort nicht. Unter Linux meldet ein Socket mit ungelesener Antwort kein Ende, unter Windows kommt ein Reset. Die Pforte war in Ordnung (Verbindung nach der Schonfrist von einer Sekunde zu). Jetzt stehen zwei Tests da: eine halbe Anfrage, die wirklich auf den Körper wartet (`GATEWAY_DOCKER=0`, Trennung nach der Frist, keine Antwort), und eine sofort abgelehnte (`GATEWAY_DOCKER=1`, Antwort kommt, Trennung nach der Schonfrist). Beide Clients lesen mit. `gatewayStart` setzt `GATEWAY_DOCKER` fest, der Test hängt so nicht mehr davon ab, ob er im Container läuft.

## 18.12.2026: Prüfkette: Abbruch räumt auf, wackelnder Test

### Für Entwickler
- Ein Abbruch von `tools/check.mjs` oder `tests/all.mjs` beendet jetzt den ganzen Prozessbaum (Testskripte, Server der App und der Pforte, Edge): `tools/process-tree.mjs` (`treeSpawn`, `treeKill`, `abortInstall`), unter Windows mit `taskkill /T /F`, unter Linux über die Prozessgruppe. Die schnellen Schritte von `check.mjs` laufen asynchron, damit Strg+C und SIGTERM sofort wirken.
- Wird der Läufer hart beendet, beenden sich Testskripte und Server nach spätestens zwei Sekunden selbst (`tests/parent-watch.mjs`, `LAYERHOLM_PARENT_PID`).
- Ein Testskript über zehn Minuten wird samt Kindern beendet und gilt als rot (`LAYERHOLM_TEST_TIMEOUT_S` kürzt die Frist), ein einzelner Unit-Test bekommt fünf Minuten (`--test-timeout`). Test: `tests/abort-test.mjs`, mit Gegenprobe.
- Wackelnder Test `tests/long-term-test.mjs` („fetch failed“): `startServer` gab einem Server, der unter Last länger als 36 Sekunden zum Starten brauchte, `isReady = false` und der Test fragte trotzdem an. Die Frist beträgt jetzt 120 Sekunden und endet früher, wenn der Prozess endet (`tests/helpers.mjs`, `tests/gateway-helpers.mjs`). `long-term-test` prüft `isReady` und nennt sonst den Start-Log. Test: `tests/start-wait-test.mjs`.
- Test-Server (App und Pforte) halten Leerlauf-Verbindungen 60 statt 5 Sekunden offen (`tests/keep-alive-preload.mjs`). Steht ein Testprozess länger still, scheiterte sonst ein `POST` mit „fetch failed“. Test mit Gegenprobe: `tests/keep-alive-test.mjs`.

## 18.12.2026: Windows-Setup zeigt alle Angaben, Dienste starten sofort

### Das ändert sich für dich
- **Seite „Bereit zur Installation“.** Das Setup zeigt jetzt auch Datenordner, Port, Zugriff auf den Datenordner und die Erreichbarkeit im Heimnetz, nicht mehr nur Zielordner und Aufgaben. Bei einem Update steht hinter den Werten, die du von der bisherigen Installation behältst, „(übernommen)“.
- **Start nach dem Hochfahren.** Layerholm und die Gast-Pforte starten jetzt mit dem Hochfahren. Bisher wartete Windows rund zwei Minuten, weil beide Dienste auf „Automatisch (verzögert)“ standen. Im Test war die App etwa 10 Sekunden nach dem Hochfahren erreichbar, vorher nach rund 130 Sekunden. Ein Update stellt die Dienste um. Auf echter Hardware ist das nicht geprüft.

### Für Entwickler
- `tools/windows/layerholm.iss`: neue Funktion `UpdateReadyMemo` mit `ReadySettings`, `AccessText` und `KeptMark`. `<delayedAutoStart>` ist aus beiden Dienst-Beschreibungen entfernt (kein Funktionsschalter: Das Verzögern brachte nichts, die App braucht beim Start weder Netz noch andere Dienste).
- Tests: `unit/windows-setup` (vier neue, auf dem Stand fdbb7aac rot). Messung auf dem Windows-Testrechner: Neustartbefehl bis Antwort auf `/health` vorher 143, 146 und 143 s, nachher 25, 25 und 25 s.

## 18.12.2026: Zeitzone als Einstellung

### Das ändert sich für dich
- **Zeitzone in der App.** Unter *Einstellungen › System › Zeitzone* wählst du die Zone aus einer Liste, gängige Zonen stehen oben. Die Wahl gilt sofort, ein Neustart ist nicht nötig. Sie liegt in der Datenbank und bleibt bei Updates erhalten, auch unter Windows. Ein Eintrag in `layerholm-dienst.xml` ist nicht mehr nötig.
- **Reihenfolge.** Erst die Einstellung in der App, dann `TZ_DISPLAY` aus der Umgebung, dann Europe/Berlin. Lässt du die Auswahl auf *Automatisch*, gilt wie bisher `TZ_DISPLAY`. Im Home-Assistant-Add-on gilt ohne beides die Zone des Supervisors. Docker und Linux bleiben bei Berlin, weil `TZ` dort oft UTC oder leer ist. Die Auswahl nennt bei *Automatisch*, welche Zone gerade gilt.
- **Was davon abhängt.** Der Tag bei Buchungen und Dateinamen, die Nachtsicherung (ab 3 Uhr), die Zeitpläne (Komplettsicherung, Monatsbericht), die Ruhezeit der Meldungen und die Datumsangaben in Auswertungen und Rechnungen. Die Uhrzeiten in der Oberfläche zeigt dein Gerät weiter in seiner eigenen Zeitzone.
- **Home Assistant und Windows.** Datumsangaben in der Datenbank (zum Beispiel „bezahlt am“ und die Auswertungen der letzten 60 oder 90 Tage) folgen jetzt der Zone der App. Bisher folgten sie der Zone des Systems und konnten bei einer anderen Zone als Berlin um einen Tag abweichen.
- **Rückweg.** Eine ältere Fassung ignoriert die Einstellung und rechnet wieder mit `TZ_DISPLAY` oder Berlin. Sie läuft ohne Fehler weiter.

### Für Entwickler
- Neu: `lib/core/time-zone.js` (Wahl der Zone, SQL-Funktion `local_offset()`). `TZ` in `util.js` ist eine Live-Bindung mit `setTimeZone()`. Die SQL-Modifikation `localtime` kommt nirgends mehr vor, SQLite folgt damit nicht mehr der Systemzone. Die zwei Trigger für „bezahlt am“ lesen den Offset aus der Einstellung `time_zone_offset` und rufen keine Funktion der App auf, damit eine ältere Fassung sie weiter ausführen kann. `TZ` wird nicht mehr durch die Module gereicht, sie importieren es.
- Tests: `unit/time-zone.test`, `zone-setting-test` (Fake-Uhr, Berlin gegen New York, Kiritimati und Pago Pago), `unit/doc-install-tests`.

## 18.12.2026: Sicherheit: vier kleine Lücken geschlossen

### Sicherheit
- **Umzugspaket ohne Verschlüsselung.** Ein unverschlüsseltes Paket nimmt die Schlüssel und Passwort-Daten der Gast-Pforte nicht mehr an. Diese Dateien gehören nur in verschlüsselte Pakete. Spielst du ein unverschlüsseltes Paket ein, ignoriert Layerholm sie, schreibt einen Hinweis ins Protokoll und meldet es im Ergebnis. Das Paket selbst wird ganz normal eingespielt.
- **Gast-Pforte bei halben Anfragen.** Wer viele Anfragen anfängt und nie beendet, hielt die Verbindungen der Pforte bis zu 30 Sekunden besetzt. Jetzt trennt die Pforte nach 10 Sekunden. Fotos und Dateien der Gäste sind nicht betroffen: Ein Upload hat nach der Prüfung von Anmeldung und Kontingent seine eigene, längere Frist.
- **Drucker-Adresse nur für Berechtigte.** Die Einstellungen gaben die alte Drucker-Adresse und Seriennummer auch an Konten mit „Nur ansehen“ weiter. Jetzt sehen nur Admin und Werkstatt diese Werte. Die Oberfläche braucht sie dort nicht.
- **Rückweg zur vorigen Fassung.** `install.sh --rollback` läuft mit Root-Rechten und spielt eine Kopie aus dem Ordner `backups` ein. Layerholm nimmt dafür nur noch eine echte Kopie vor dem Update: eine gewöhnliche Datei (kein Link), ein Name `vorher-update-….db`, eine gültige Merkdatei und eine Layerholm-Datenbank. Alles andere weist der Rückweg ab und ändert nichts. Der Rückweg öffnet die Kopie, ohne einem Link zu folgen, und prüft die geöffnete Datei. Auch ein Link, der erst nach der Prüfung gesetzt wird, hilft nicht mehr.
- **Hinweis bei unverschlüsseltem Paket.** Nach dem Einspielen sagt Layerholm: „Schlüssel der Gast-Pforte aus einem unverschlüsselten Paket übernimmt Layerholm nicht.“

## 18.12.2026: Vermerk „Von der Werkstatt eingetragen“ bleibt nach dem Neuaufbau

### Das musst du tun
- **Meist nichts.** Aktualisiere App und Gast-Pforte zusammen. Aktualisierst du nur die App, bleibt alles wie bisher. Die Pforte setzt den Vermerk erst nach dem Update wieder.

### Das ändert sich für dich
- **Der Vermerk geht beim Neuaufbau nicht mehr verloren.** Hast du einen Wunsch für einen Gast eingetragen, sieht der Gast ihn mit dem Vermerk „Von der Werkstatt eingetragen“. Baust du die Pforte neu auf (*Einstellungen › Drucken für andere*), merkt sich Layerholm den Vermerk und setzt ihn wieder. Wünsche, die der Gast selbst gestellt hat, bekommen keinen.
- **Wünsche von vor dem Update.** Hat die Pforte den Vermerk noch, übernimmt ihn Layerholm beim nächsten Abgleich. Ein Neuaufbau vor diesem Abgleich verliert ihn für diese Wünsche.
- **Ältere Gast-Pforte.** Sie kennt den Vermerk nicht. Layerholm meldet keinen Fehler, der Neuaufbau läuft wie bisher.

### Für Entwickler
- **Datenbank.** Neue Spalte `wishes.entered_by_workshop` (`INTEGER NOT NULL DEFAULT 0`, wird beim Start ergänzt). Die vorige Fassung ignoriert sie, der Rückweg bricht nicht. Keine `NAMES_VERSION` nötig.
- **Leitung App und Pforte.** Neuer Befehl `wish_mark_workshop` (`refs`: 1 bis 20 Nummern, setzt den Vermerk in `workshop_wishes`, wiederholbar). Die App sendet ihn nach jedem Paket des Neuaufbaus. Eine ältere Pforte antwortet „Unbekannter Befehl“, die App übergeht das still. Neues Feld `entered_by_workshop: true` in `/sync/wish` und in den Zeilen von `/sync/reconcile`; eine ältere App liest es nicht. Das Protokoll bleibt 10.
- Tests: `tests/unit/wish-mark-rebuild.test.mjs`, `tests/unit/wish-workshop-mark-column.test.mjs`, `tests/gateway-wish-for-guest-test.mjs`, `tests/wish-for-guest-app-test.mjs`.

## 18.12.2026: Meldungen gehen nicht mehr verloren

### Behoben
- **Meldungen aus der Ruhezeit.** Layerholm löschte gesammelte Meldungen, bevor es sie schickte. War Telegram, ntfy oder der Mailserver am Morgen nicht erreichbar, waren sie weg. Jetzt bleibt eine Meldung in der Warteschlange, bis der Versand klappt, und wird jede Minute neu versucht. Der Fehler steht unter *Mehr › Status*.
- **Dringende Meldungen.** Sicherheitsmeldungen der Gast-Pforte, Notaus, Rauchmelder und andere dringende Meldungen ohne Einmal-Schlüssel gingen bei einem Versandfehler verloren. Jetzt werden sie erneut versucht, auch in der Ruhezeit.
- **Normale Meldungen ohne Einmal-Schlüssel.** Scheitert der Versand sofort, kommen auch sie in die Warteschlange und werden neu versucht. Gleiche Meldungen hält die Warteschlange nur einmal, damit nach einem langen Ausfall nicht viele gleiche Nachrichten auf einmal ankommen.
- **Telegram-Gruppe.** Scheitert nur der Versand in die Gruppe, steht der Fehler jetzt auch unter *Mehr › Status*.
- **Grenze.** Eine normale Meldung, die drei Tage lang nicht ankommt, wird verworfen, eine dringende nach 14 Tagen. Layerholm schreibt das ins Protokoll und zeigt es unter *Mehr › Status*.

## 18.12.2026: Einrichtungscode und Gast-Pforte

### Das ändert sich für dich
- **Der Einrichtungscode lässt sich nicht mehr von einem fremden Gerät sperren.** Bisher reichten neun falsche Versuche von irgendeinem Gerät im Netz, und Layerholm lehnte zehn Minuten lang auch den richtigen Code ab. Jetzt zählt jede Adresse für sich: Ein Gerät, das falsch rät, sperrt nur sich selbst. Dein Gerät mit dem richtigen Code kommt weiter hinein. Dazu gibt es eine großzügige Grenze für alle Adressen zusammen, gegen Raten von vielen Geräten aus. Sie hebt sich nach höchstens zehn Minuten von selbst auf, und ein Neustart von Layerholm hebt sie sofort auf.
- **Die Gast-Pforte ist nach dem Einschalten schnell verbunden.** Nach `systemctl enable --now layerholm-gateway` und dem Schalter in der Oberfläche zeigte die Seite *Gäste* bis zu einer Minute „Pforte nicht erreichbar“. Jetzt versucht die App sofort und dann alle drei Sekunden, bis die Pforte antwortet (höchstens zehn Wiederholungen, danach wieder im normalen Takt von 20 Sekunden). Die Seite *Gäste* aktualisiert sich von selbst und zeigt nach wenigen Sekunden „Pforte verbunden“. Der Hinweis auf die Wartezeit ist aus Seite und Anleitung entfernt.

### Für Entwickler
- `lib/auth/setup-code.js`: Zähler je Adresse (`addressOf`, in `server.js` ist es `brakeAddressOf` der Anmeldebremse), globale Grenze `MAX_FAILS_ALL` je Zeitfenster. Tests in `tests/unit/setup-code.test.mjs`.
- `lib/gateway/gateway-start.js` (`startTakt`): Durchgang beim Einschalten der Funktion und schnelle Wiederholversuche, solange die Pforte noch nie oder zuletzt nicht antwortete. Tests in `tests/unit/gateway-l11r-lock.test.mjs`.

## 18.12.2026: Sicherung: Pakete von heute bleiben, Klartext-Pakete löschen

### Das ändert sich für dich
- **„Jetzt sichern“ ersetzt kein verschlüsseltes Paket mehr durch ein unverschlüsseltes.** Hast du die Verschlüsselung ausgeschaltet (oder eingeschaltet) und sicherst am selben Tag noch einmal, bleibt das Paket von heute mit dem anderen Zustand als `layerholm-JJJJ-MM-TT-HHMM.tar` liegen. Je Zustand bleibt das früheste Paket des Tages.
- **Unverschlüsselte Pakete löschen.** Ist die Verschlüsselung an, zeigt *Einstellungen › Datensicherung* im Abschnitt Verschlüsselung, wie viele unverschlüsselte Pakete noch im Ordner `backups` liegen (Anzahl, Größe, ältestes Datum). Der Knopf „Unverschlüsselte Pakete löschen“ entfernt sie nach einer Rückfrage. Er löscht nur Pakete von Layerholm (die App prüft den Dateikopf, nicht nur den Namen), nie verschlüsselte, nie das Belegarchiv und nichts auf dem NAS. Stände vor einem Update für den Rückweg und ein einziges Medienpaket bleiben liegen, bis ein verschlüsseltes da ist. Ohne verschlüsseltes Nachtpaket löscht die App nichts. Nur Admins, mit Eintrag im Protokoll. Auf dem NAS-Ziel löschst du selbst.

## 17.12.2026: Docker: Abbild selbst bauen

### Das ändert sich für dich
- **Kein fertiges Docker-Abbild.** Layerholm veröffentlicht keins. Der Grund ist die Lizenz: Ein fertiges Abbild würde Programme unter der GPL (zum Beispiel `samba-client`, `clamav`, `ffmpeg`) weitergeben. Du baust das Abbild selbst aus dem Paket, und dein Rechner lädt diese Programme aus den Alpine-Paketquellen.
- **Installieren und updaten.** Entpacke das Paket und führe im Ordner `layerholm` den Befehl `docker compose up -d --build` aus. Vor einem Update merkst du dir die bisherige Fassung mit `docker tag layerholm:lokal layerholm:vorige`. Eine Anmeldung bei einer Registry brauchst du nicht mehr, `docker compose pull` entfällt. Der Rückweg steht in der Anleitung.
- **Neuer Abbildname.** Die Compose-Datei nennt das selbst gebaute Abbild `layerholm:lokal`. Deine Daten im Ordner `data` bleiben.
- **Geprüft** auf Debian 12 mit Docker Compose v2 (Neuinstallation und Update). Ungeprüft bleiben ARM und NAS.

## 17.12.2026: Doku: Prüfstand und Zeitzone

### Das ändert sich für dich
- **Windows entfernen.** Nach der Deinstallation bleibt auch `C:\ProgramData\Layerholm-Gateway` liegen, wenn du die Gast-Pforte eingerichtet hattest. Dort stehen die Daten deiner Gäste. README, Anleitung und die Meldung am Ende der Deinstallation nennen den Ordner und sagen, wie du ihn entfernst (PowerShell als Administrator).
- **Was geprüft ist.** Die Anleitung sagt jetzt, was auf echten Systemen lief: Windows 11 (Neuinstallation, Update, Rückweg, Verschlüsselung, Deinstallation) und Debian 12 mit Docker (Release-Paket und Klon, Update, Rückweg, Verschlüsselung). Ungeprüft bleiben ARM und NAS, das fertige Docker-Abbild, Ubuntu und der Raspberry Pi.
- **Zeitzone.** Die App rechnet Tagesdatum und Nachtsicherung in `TZ_DISPLAY`, Vorgabe Europe/Berlin. Unter Windows richtet sie sich nicht nach der Windows-Zone. Ein eigener Eintrag in `layerholm-dienst.xml` geht beim Update verloren. Eine Einstellung in der App ist geplant. Im Home-Assistant-Add-on setzt der Supervisor die Zone, in Docker stellst du `TZ` und `TZ_DISPLAY` in der Compose-Datei ein.
- **Linux entfernen, Befehl berichtigt.** Der Befehl für die Reste der NodeSource-Paketquelle nannte eine Datei, die es nicht gibt (`preferences.d/nodesource`). Die Datei heißt `nodejs`. Der Befehl löscht jetzt auch den Schlüssel `nodesource.gpg`. Die Befehle für `clamav-freshclam` und `avahi-daemon` liefen auf Debian 12 sauber durch: danach läuft nichts mehr, `apt-get update` meldet keinen Fehler.

## 17.12.2026: Doku nach Installationstests

### Das ändert sich für dich
- **Umzugspaket in eine Installation mit Konto.** Die Anleitung sagt jetzt, was bleibt und was ersetzt wird. Konten, Passwörter, API-Schlüssel, Rechnungen, Zahlungen und Mahnungen bleiben, wie sie sind. Für einen vollständigen Umzug installierst du frisch und spielst unter *Willkommen › Daten einspielen* ein.
- **Gast-Pforte unter Linux einschalten.** Die Anleitung nennt alle Schritte: `GATEWAY_ENABLED=1` in `/var/lib/layerholm-gateway/gateway.env`, dann `systemctl enable --now layerholm-gateway`, dann der Schalter in der Oberfläche. Danach kann die App etwa eine Minute lang „Pforte nicht erreichbar“ zeigen. Die Seite *Gäste* sagt das jetzt auch.
- **Verschlüsselung einschalten.** Pakete und `vorher-…`-Dateien von vor dem Einschalten bleiben unverschlüsselt liegen, auch auf dem NAS-Ziel. Das Belegarchiv bleibt immer unverschlüsselt. Anleitung und der Hinweis in *Datensicherung* sagen es jetzt. Wer die alten Dateien nicht will, löscht sie selbst.
- **Linux entfernen.** `install.sh --remove` nennt am Ende zwei weitere Reste mit dem Befehl, der sie entfernt: die laufenden Dienste `clamav-freshclam` und `avahi-daemon` und die NodeSource-Paketquelle.

## 17.12.2026: Proxmox-Skript nennt die richtige Adresse

### Das ändert sich für dich
- **Das Proxmox-Skript zeigt am Ende eine Adresse, die im Browser geht.** Hatte der neue Container eine IPv6-Adresse vor der IPv4-Adresse, stand dort etwas wie `http://fd00:…:3000`. Jetzt steht die IPv4-Adresse da.

## 17.12.2026: Windows: Rückweg-Fenster und Deinstallation

### Behoben
- **Windows, Rückweg: Umlaute im Fenster.** Das Fenster von *Layerholm – Vorige Fassung wiederherstellen* zeigte die Meldungen des Werkzeugs mit falschen Zeichen („zur┼ück“, „hei├ƒt“). Das Skript stellt die Ausgabe jetzt auf UTF-8, solange sie in einem echten Fenster steht.
- **Windows, Deinstallation: leerer Ordner `app`.** Der Ordner `C:\Program Files\Layerholm\app` blieb leer zurück. Die Deinstallation entfernt ihn jetzt am Ende.

### Für Entwickler
- Tests `windows-rollback.test.mjs` (Ausgabe auf UTF-8) und `windows-setup.test.mjs` (Ordner `app` am Ende der Deinstallation), beide mit Gegenprobe. Der Quelltext ist geprüft, das Verhalten auf dem Windows-Testrechner (Neuinstallation, Update, Rückweg, Deinstallation mit Setup 27f2bd12).

## 17.12.2026: Home Assistant und Docker: Rückweg und Hinweise

### Das musst du tun
- **Nichts.** Die Änderungen betreffen das Protokoll beim Start und die Anleitung.

### Das ändert sich für dich
- **Kein Fehlerhinweis mehr bei jedem Start mit eingeschalteter Gast-Pforte.** Unter Docker und im Home-Assistant-Add-on stand bei jedem Start die Zeile „Start fehlgeschlagen: Schlüsseldatei gibt es schon“. Der Schlüssel war in Ordnung, die Pforte lief. Diese Zeile steht nicht mehr im Protokoll. Fehlt der Schlüssel wirklich, meldet der Start das weiter.
- **Der Rückweg unter Docker in der Anleitung stimmt jetzt.** Die Pforte wird vor dem Datenstand zurückgesetzt, als Benutzer der Pforte (`--user 10100`). Nach dem Zurückspielen läuft kein weiteres `docker compose run` mit dem neuen Abbild, sonst benennt der Start die Ordner wieder um. Wer von einer Fassung mit `image: layerholm:latest` kommt, merkt sich das alte Abbild mit `docker tag layerholm:latest layerholm:vorige`.
- **Home-Assistant-Add-on:** Die Anleitung sagt jetzt, dass die Kopie aus der Home-Assistant-Sicherung bei eingeschalteter Verschlüsselung auf der Einrichtungsseite mit dem Passwort eingespielt wird.

## 17.12.2026: Alte Namen gelten bis zur übernächsten Fassung

### Das musst du tun
- **Nichts, solange du die App nur im Browser benutzt.** Die Namen in der Oberfläche und in deinen Daten stellt Layerholm selbst um.
- **Nutzt du eigene Skripte, Kurzbefehle, Home Assistant oder einen API-Schlüssel, prüf sie vor der übernächsten Fassung.** Dann schalten wir die alten Namen ab. Unter *Mehr › Status › Alte Namen* siehst du, welche alten Namen noch benutzt werden. Steht dort nichts, kannst du nichts verpassen.

### Das ändert sich für dich
- **Alte Namen in Anfragen gelten weiter.** Das sind 94 Felder von 41 Schnittstellen, zum Beispiel `sekunden` beim Aufzeichnen der Diagnose, `zweck` beim Wunsch, `kundenart` beim Kunden, `platz` beim Hotend, `passwort` bei der Sicherung, `aktion` und `tage` bei den Gästen, `gramm` und `strom` bei „Was kostet das?“. Die App antwortet nur noch mit den neuen Namen. 44 der alten Felder gelten dauerhaft für Skripte, die anderen 50 hat nur die Oberfläche der App gesendet.
- **Alte Adressen gelten weiter**, zum Beispiel `/api/unkosten`, und alte Umgebungsvariablen, Schalter und Skriptnamen (`install.sh --zurueck`, `PFORTE_AKTIV`). Das Update benennt Dienst, Dateien und Ordner selbst um.
- **Einstellungen, Tabellen und Spalten heißen jetzt englisch.** Das Update stellt sie beim Start um, vorher legt es eine Sicherung an. Alte Sicherungen spielst du weiter zurück, und der Rückweg zur vorigen Fassung gibt die alten Namen zurück.
- **Die Status-Seite zählt mehr mit.** *Mehr › Status › Alte Namen* zeigt jetzt auch, ob eine ältere Gast-Pforte noch Protokoll 9 spricht, und wie viele Tabellen, Spalten, Einstellungen und Werte der letzte Start umgestellt hat.
- **Was bleibt:** Texte in der App bleiben deutsch, ebenso die Auskunft nach Art. 15, gespeicherte Rechnungen und die Felder, die die Waage sendet.

### Für Entwickler
- **`tools/german-props.mjs` zählt bleibende Namen getrennt.** Die Liste `tools/german-props-keep.tsv` ordnet jeden deutschen Namen in Produktion und Browser einer Klasse zu (547 Namen: 335 bleiben mit Grund, 212 sind offen). Der Stand vergleicht nur die offenen Namen (Produktion 210/1193, Browser 63/175). Ein deutscher Name, der nicht auf der Liste steht, macht die Prüfung rot. Test: `tests/unit/german-props-keep.test.mjs`.
- **`german-names` sieht die versteckten Bezeichner.** `props_only` ist in `woerter` aufgegangen. Der Zähler steht jetzt bei 543 (lib 193, gateway/lib 55, shared 12, tools 23, tests 168, Browser 84, Gäste-Seiten 8) und darf nur sinken. Umbenannt ist nichts.
- **Test `tests/unit/legacy-blocks.test.mjs`:** jedes Feld jedes Blocks der Alias-Tabelle (B1 bis B5, D2, D3, F3) wird gezählt, dazu Protokoll 9 und der Bericht von `namesMigrate`.

## 17.12.2026: Interne Aufräumarbeit in den Tests, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Die App ändert sich nicht, nur die Tests.

### Für Entwickler
- **Hilfsfunktionen, lokale Namen und Eigenschaften von Testobjekten in `tests/**` englisch** (rund 130 Namen, Tests 639 → 508 Namen, 7100 → 5854 Stellen). Beispiele: `schleuse` → `gate`, `zaehle` → `countRows`, `neustart` → `restartServer`, `behalten` → `keepData`, `bereit` → `isReady`, `anlegen` → `makeBackup`.
- **Bewusst deutsch geblieben:** alles, was ein Test an die App schickt oder von ihr liest (Felder alter Fassungen in Alias-Tests und in Tests gegen echte alte Fassungen, Draht-Schlüssel der Pforte, Spalten alter Tabellen, Antwortschlüssel des Materialkatalogs), Optionen und Ergebnisse der Prüfwerkzeuge in `tools/`, Umgebungsvariablen, Namen, die der Browser-Code oder App-Code exportiert, und Schlüssel, die als Zeichenkette gebildet werden.

## 17.12.2026: Fehler im Katalog-Vorschlag behoben

### Behoben
- **Der Vorschlag im Materialkatalog verstümmelt keine Kennungen mehr.** Hießen eine Frage oder Antwort im Katalog `kurz`, `punkte` oder `ausschluss`, schrieb die Übersetzung alter Feldnamen diese Kennung in der Vorschau um, und der Vorschlag blieb leer oder die Anfrage scheiterte mit „Unbekannte Frage oder Antwort“. Die Übersetzung lässt freie Zuordnungen jetzt unangetastet. Das Speichern des Katalogs war nie betroffen.

### Geändert
- Rund 130 interne Namen in der Verbindung zur Gast-Pforte und in der Gäste-Verwaltung sind englisch. Für dich ändert sich nichts: Texte bleiben deutsch, die Verbindung zur Pforte sendet dieselben Bytes, die Auskunft nach Art. 15 bleibt deutsch, gespeicherte Daten bleiben unverändert.

## 17.12.2026: Interne Aufräumarbeit im Browser, Zubehör-Filter bleiben erhalten

### Das musst du tun
- **Nichts.** Du siehst keinen Unterschied. Das Zubehör merkt sich Suche, Kategorie, Lagerort und „auch aufgebrauchte“ wie vorher; ein Filter, den ein älterer Stand gespeichert hat, wird einmal übernommen.

### Für Entwickler
- **Eigenschaften und Variablen in `public/*.js` und `gateway/public/*.js` englisch** (rund 75 Namen, Browser 296 → 221 Namen, 807 → 470 Stellen). Beispiele: `bleibtGesperrt` → `staysBlocked`, `zubOrte` → `accessoryLocations`, `profilAbdeckung` → `profileCoverage`, die Zustandsfelder der Wunschseite (`wartend` → `pending`, `laeuft` → `running` u. a.), die Quellen der Einstellungslisten (`titel`, `gruppe`, `laden` → `title`, `group`, `load`), die Platzvorschläge (`proben` → `samples`).
- **`data-*`-Attribute ohne Bezug in CSS oder Tests** heißen englisch (`data-art` → `data-kind`, `data-tage` → `data-days`, `data-pk-punkt` → `data-pk-point` u. a.). Hash-Routen, IDs und Attribute mit CSS- oder Test-Bezug bleiben.
- **Gespeichertes bleibt lesbar.** `zubUi` trägt `place` und `all` statt `ort` und `alle`, die alten Schlüssel liest `zubStoredUi` einmal; ebenso `pfPick.manual` statt `von_hand`.
- **Bleibt deutsch:** alles, was der Server sendet oder erwartet, die Auskunft der Pforte, Enum- und Statuswerte, Namen mit Schlüssel im Speicher des Browsers und die Wörter in `terms.js`.
- Test `tests/f7-edge-test.mjs` (Edge, 375 und 1280 px, hell und dunkel, alle Funktionen an, jede Route) mit Gegenprobe. Prüfhelfer für Überlauf, Fehlerfang und Routenliste stehen jetzt in `tests/edge-cdp.mjs`.

## 17.12.2026: Kleine Fehler behoben

### Behoben
- **Ein Aufruf mit nur einem Feld löscht die Druckerverbindung nicht mehr.** `PUT printer/config` mit `{ id, camera_url }` setzte IP-Adresse, Seriennummer und „mitlesen“ zurück. Das traf vor allem Skripte mit API-Schlüssel. Jetzt ändert der Aufruf nur Felder, die er sendet. Ein leeres Feld (`ip: ""`) löscht weiter, ebenso `code: "-"`.
- **Die zweite Rückfrage zur Rolle kommt gleich.** Nach „Rolle raus?“ erschien die Frage zur Fremdrolle erst beim nächsten Seitenaufruf. Sie kommt jetzt, sobald sich das Fenster der ersten Antwort schließt.
- **Wunschtermin im Dialog „Druckwunsch“.** Mit der Funktion „Termine am Druckwunsch“ steht dort das Feld „Wunschtermin (optional)“. Es gilt für eigene Wünsche und für Wünsche, die du für einen Gast einträgst.
- **Sicherung mit Zeitzone UTC: Uhrzeiten in Dateinamen und Zeitplan.** Die Uhrzeit im Namen eines beiseitegelegten Pakets (`-HHMM`), im Namen der Komplettsicherung und im Namen von „Stand vorher“ steht jetzt in der Anzeige-Zeitzone, ebenso der Zeitplan „02:00“ der Komplettsicherung. Vorher galt die Zeit des Prozesses. Alte Namen bleiben gültig.

### Für Entwickler
- **`GET purchase-receipts` antwortet mit `receipts` und `other_devices`** statt `belege` und `mit`. Kein Skript braucht ein Alias: Die Felder gibt es nur in der Antwort. `geraete` und `typ` in den Antworten dieser Route bleiben vorerst deutsch.
- **`public/sales.js`:** `customer_type` ist als `'private'|'company'|'club'|'authority'` typisiert.
- **Zeit-Helfer** `zoneParts` und `zoneInstant` in `lib/util/local-time.js` rechnen Wanduhr und Zeitpunkt in einer beliebigen Zone. `completeLastSlot`, `completeDue` und `stamp` nehmen optional eine Zone.
- **Tests mit Gegenprobe:** `n1-printer-config-test`, `unit/ams-open-after-close.test`, `n1-wish-date-edge-test` (Edge, 375 und 1280 px, hell und dunkel), `n1-zone-test` (Fake-Uhr, `TZ=UTC`, 23:30 und 02:30 UTC). `backup-test` rechnet den Zeitplan in der Anzeige-Zeitzone.

## 17.12.2026: Gäste und Wünsche: interne Aufräumarbeit, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Du siehst keinen Unterschied. Ein Browser-Tab, der schon offen war, lädt die Seiten „Gäste“ und „Wünsche“ einmal neu (F5), dann passt er zur neuen App.

### Für Entwickler
- **Antworten der Gast-Pforte tragen nur noch englische Namen.** Das gilt für Gästeliste (`guests` mit `state`, `invitation_until`, `expires_at`, `permanent`, `account_created_at`, `block_pending`), Einladung und neuen Link (`guest`, `path`, `link_days`), Status (`enabled`, `configured`, `connected`, `last_sync`, `last_error`, `version_mismatch`, `gateway_files`, `guest_address`, `state_rejected`, `deletions_open`), Selbsttest (`self_test` mit `permission_system`, `separation`, `checked_at`), Zugang (`choice`, `gateway`, `adopted`, `rejected`, `hint`), Notfall-Sperre (`locked`, `unlock_pending`, `gateway`, `since`, `confirmed`, `hint`), Neuaufbau, Katalog, Löschprotokoll (`entries`) und Abholung (`ready_for_pickup`, `pickup_hint`, `photo`, `photo_rejected`, `appointment` mit `day`, `time`, `by`, `state`). Die Brücke `selfTestApi` fällt weg.
- **Alte Anfragefelder gelten weiter** (Block `# B4` in `lib/http/field-aliases.tsv`, nur mit Anmeldung und passender Rolle, gezählt unter *Mehr › Status › Alte Namen*): `link_tage`, `konto_tage`, `dauerhaft`, `aktion`, `tage`, `wahl`, `bestaetigt`, `an`, `abholbereit`, `hinweis`, `termin` (`tag`, `zeit`), `termin_bestaetigen`, `foto`, im Katalog `katalog`, `fragen`, `antworten`, `punkte`, `ausschluss`, `rueckfrage`, `kurz`.
- **Bleibt deutsch:** der Draht zur Pforte (byte-gleich), gespeicherte Daten (Katalog in der Einstellung `pforte_katalog`, Bericht des Neuaufbaus, Zähler im Löschprotokoll), die Auskunft nach Art. 15 und das Feld `foto` beim Wunsch für einen Gast. Die Übersetzung an der Kante steht in `lib/gateway/gateway-names.js`.
- Test `tests/b4-names-test.mjs` mit Gegenprobe (ohne den Block `# B4` wird er rot).

## 17.12.2026: Interne Aufräumarbeit an Diagnose, Update-Prüfung und Funktionsliste

### Das ändert sich für dich
- **Nichts.** Das sind interne Aufräumarbeiten.

### Für Entwickler
- **88 interne Namen in `lib/core/*` und `server.js` englisch** (Diagnose, Rechte-Hinweise, Programme, Update-Prüfung, Begriffe, Funktionsliste). Die Funktionsliste heißt jetzt `group`, `usage`, `usageFree`, `warning`, `needs`, `settingsJump`, `titleSlim`, `descriptionSlim`; der Browser liest sie aus `/gen/features.js`.
- **Antwortfelder englisch, alte Anfragefelder per Alias** (Block `# F3` in `lib/http/field-aliases.tsv`): „Aufräumen mit Auswahl“ (`kind`, `entries`, `count`, `attached_to`, `print_id`, `protected`, `deleted`, `skipped`, `confirm_needed`), „Was kostet das?“ (`grams`, `seconds`, `power`, `failed_prints`, `work_min`, `rounding`, `parts`, `sum`, `rounded`, `euro_per_kg`, `printer`, `defaults`), „Auf einen Blick“ (`tight`, `last_print`, `maintenance`, `wishes`), `accessory_location`, `data_hint`, `material_help_default`, `encryption`/`encryption_off`, `receipt` bei Reparaturen, `reset` bei der Kamera. Alte Anfragen mit `art`, `gramm`, `sekunden`, `strom`, `fehldrucke`, `arbeit_min`, `rundung` und `verschluesselung_aus` gelten weiter.
- **Bleiben deutsch:** gespeicherte Werte (Update-Stand `geprueft`, `fehler`), Werte auf der Leitung (Rundungsschlüssel `auf1`, Tab-Kennungen der Leiste), Attribute für Home Assistant, Optionsnamen, die Code in anderen Ordnern liest.

## 17.12.2026: Interne Aufräumarbeit an Kamera, Bot, Sicherung und Drucker

### Das ändert sich für dich
- **Nichts.** Das sind interne Aufräumarbeiten.

### Für Entwickler
- **`printer/live`: `print.state_de` heißt jetzt `state_label`.** Gleiches gilt für Bot, MCP, den Home-Assistant-Sensor und den Browser. Niemand außerhalb der App liest das Feld: Die HA-Integration bekommt nur den Wert als Sensorzustand, MCP-Clients bekommen ihr eigenes Feld `zustand`. Darum gibt es keine Übergangszeit mit beiden Namen. Ein offener Browser-Tab zeigt das Statuswort erst nach dem Neuladen wieder. Test: `tests/unit/state-label.test.mjs` mit Gegenprobe.
- **`printer/live` → `known_hotends`: `platz` und `wechsler` heißen `tool_slot` und `changer`.** Test mit Gegenprobe in `tests/h2c-hotends-test.mjs`.
- **Rein interne Namen in `lib/camera`, `lib/bot`, `lib/backup`, `lib/printers`, `lib/printing` sind englisch** (Kamera-Schleuse, Kamera-Diagnose, Zeitraffer, Docker-Datenordner, Windows-Freigabe, Druckertypen, Hotend-Erkennung, Druckarchiv). Gespeichertes bleibt: Sicherungsköpfe, Paketformat, Einstellungsschlüssel, Spalten. Die Zeitlogik von `backupTick` und `hourInTimeZone` ist unberührt.

## 17.12.2026: Interne Aufräumarbeit an Bestand, Waage und Rechnungen

### Das ändert sich für dich
- **Nichts.** Das sind interne Aufräumarbeiten.

### Für Entwickler
- **Innere Namen in `lib/inventory`, `lib/http`, `lib/scale` und `lib/billing` sind englisch.** Das sind Optionen, Rückgabewerte von Modulen, Felder von Klassen (`ws-frame`, `tls-broker`, `json-limits`, `key-throttle`, `slot-holder`) und die Anfrage-Markierung `req.device` für Waagen. Antworten der Schnittstelle, Datenbank, Einstellungen, gespeicherte Rechnungs-JSON und alles, was die Waage oder die Pforte sendet, bleiben unverändert. Darum gibt es keinen neuen Block in `field-aliases.tsv`, keine neue `NAMES_VERSION` und keinen Rückweg.

## 17.12.2026: Gast-Pforte: Dateien, Fotos und Auskunft innen aufgeräumt, nichts ändert sich für dich

### Das musst du tun
- **Nichts.** Du siehst keinen Unterschied. App und Gast-Pforte lassen sich einzeln und in beliebiger Reihenfolge aktualisieren oder zurückdrehen.

### Für Entwickler
- **44 Sync-Schlüssel sind innen englisch.** Dateien und Fotos (`datei_id`→`file_id`, `groesse`→`size_bytes`, `ergebnis`→`result`, `signatur`→`signature` und weitere), Selbsttest und Hinweise (`selbsttest`→`self_test`, `rechtesystem`→`permission_system`, `bremse`→`throttle`, `integritaet`→`integrity`, `dateien_an`→`files_on`), die allgemeinen Schlüssel `fehler`→`error`, `stand`→`state`, `tag`→`day` und die zwölf Einstellungsschlüssel des Befehls `einstellungen_setzen` (`loesch_tage`→`delete_days`, `von_aussen`→`from_outside` und so weiter). Die Tabelle steht in `shared/sync-names.js` (`INTERNAL_ENGLISH`), die Kopie in `gateway/lib/sync-names.js`. Protokoll 9 sendet weiter deutsch, Protokoll 10 englisch, beide byte-gleich wie vorher.
- **Keine neue NAMES_VERSION.** Die zwölf Einstellungsschlüssel gibt es nur auf dem Draht. Die Datenbank der Pforte (`db-names.js`) und die der App heißen schon englisch.
- **Gespeichert bleibt deutsch:** Ereignistexte (über `keysToWire9`), die Wörter der Hinweiszähler in `quota.key` (Abbildung `STORED` in `hints.js`), `separation.json` (`ergebnis`, `geprueft_am`), `gateway_sent`, die Zähler des Löschprotokolls und die Kapseldatei. Die Auskunft für Gäste (Art. 15) behält ihr deutsches Format.
- **Tests:** `sync-names-s3.test.mjs` (Tabelle gegen Code, Gegenprobe, Ränder, Bytes), `sync-protocol-s3-test.mjs` (echte Prozesse, vier Paare und Tausch im Betrieb gegen 9d900838), `sync-protocol-s3-counter-test.mjs` (ein Name nur auf einer Seite macht die Schritte rot). Die Test-Pforte startet jetzt mit `GATEWAY_FILES=1` und `GATEWAY_IMAGE_SCAN=0`.

## 17.12.2026: Nachtsicherung bei Zeitzone UTC, Tests vertragen jede Uhrzeit

### Behoben
- **Nachtsicherung bei Docker oder Home Assistant mit Zeitzone UTC.** Hattest du die Zeitzone des Containers auf UTC gestellt (`TZ=UTC`, ohne `TZ_DISPLAY`), rechnete Layerholm die Sicherung in zwei Zeiten: Die Sicherung startete ab 3 Uhr UTC, ihr Tagesname und das Aufräumen galten aber in deutscher Zeit. Die Sicherung entstand deshalb schon gegen Mitternacht deutscher Zeit (ab 23 Uhr UTC) statt ab 3 Uhr. Es fehlte keine Sicherung, nichts wurde zu früh gelöscht, und die Meldung „Nachtsicherung fehlgeschlagen“ kam nicht zu Unrecht. Jetzt gilt die 3-Uhr-Regel in derselben Zeit wie der Tagesname, also ab 3 Uhr deutscher Zeit (oder der Zeit aus `TZ_DISPLAY`). Wohnst du außerhalb Deutschlands, setze `TZ_DISPLAY` auf deine Zeitzone, sonst startet die Sicherung ab 3 Uhr deutscher Zeit. Im Docker-Abbild und in der Compose-Datei steht `TZ=Europe/Berlin`, dort ändert sich nichts. Als Home-Assistant-Add-on und unter Windows nicht geprüft.

### Für Entwickler
- **Zwei Tests waren zwischen 0 und 3 Uhr rot.** `setup-code-test` wartete auf die Startsicherung, die die App erst ab 3 Uhr Ortszeit schreibt. `rollback-k1-real-old-test` zählte ein beiseitegelegtes Klartext-Paket (`layerholm-<Tag>-<HHMM>.tar`) als neu, obwohl es nur das Paket von vor dem Einschalten unter neuem Namen war. Die App ist in Ordnung: Es entsteht keine Klartext-Sicherung bei eingeschalteter Verschlüsselung. Beide Tests prüfen jetzt die Uhr, die der Server sieht, und vergleichen den Inhalt statt des Namens.
- **Neu: `tests/clock-times-test.mjs` mit `tests/fake-clock.mjs`.** Der Test stellt die Uhr von Testskript und Server auf 23:59 und 00:01 Ortszeit, 02:59 und 03:00 Ortszeit, 23:30 UTC und einen Tag nach dem VERSION-Datum und lässt dann fünf datumsabhängige Skripte laufen. Dazu kommen drei Zeiten mit `TZ=UTC` für die Kindprozesse (23:30, 00:30 und 02:30 UTC); `setup-code-test` prüft dort, dass vor 3 Uhr deutscher Zeit keine Startsicherung entsteht.
- **Neu: `tests/local-day.mjs`.** Zwölf Tests nahmen den UTC-Tag (`new Date().toISOString().slice(0, 10)`), die App rechnet aber mit dem Ortstag. Zwischen 0 und 1 Uhr MEZ waren das zwei verschiedene Tage. Die Tests nehmen jetzt `localDay()` (Tag in der Anzeige-Zeitzone wie `today()` der App, auch wenn der Testprozess auf UTC läuft) und `localHour()`.

## 17.12.2026: Wunsch für einen Gast eintragen

### Das musst du tun
- **Meist nichts.** Die neue Funktion ist aus. Willst du sie nutzen, aktualisiere App und Gast-Pforte zusammen und schalte unter *Einstellungen › Funktionen* „Gast-Pforte: Wunsch für einen Gast eintragen“ ein. Eine ältere Pforte meldet „Die Gast-Pforte ist zu alt für diese Funktion, bitte aktualisieren.“ und legt nichts an.

### Das ändert sich für dich
- **Neu: Wunsch für einen Gast eintragen.** Im Dialog *Modelle › Druckwünsche › ＋ Wunsch eintragen* wählst du bei **Für Gast** einen Gast mit Konto. Dann ist es der Wunsch dieses Gasts: Er sieht ihn in der Pforte mit dem Vermerk „Von der Werkstatt für dich eingetragen“ und kann ihn ändern oder zurückziehen. Stand, Nachrichten, Termin, Teile, Abholung und das Foto vom fertigen Druck laufen wie bei einem Wunsch aus der Pforte. Foto, Farben, Material, Menge, Zweck, Notiz, Wunschtermin und Link gehen mit. Lässt du das Feld leer, bleibt der Wunsch bei dir wie bisher. Die Funktion ist aus, bis du sie einschaltest. Das Feld sehen nur Admins.

### Für Entwickler
- **Wunsch für einen Gast.** Neuer Befehl `wish_for_guest` (die Pforte legt den Wunsch des Gast-Kontos über denselben Weg an wie das Formular des Gasts und antwortet mit der Nummer), neuer Pfad `/sync/wunsch-bild` (englisch `/sync/wish-image`, PUT, rohe Bytes, legt ein loses Bild des Gasts ab; der Befehl hängt es in derselben Transaktion an), neue Schlüssel `request_id`, `image_ids`, `image_id`. Die App übernimmt den Wunsch danach über den normalen Weg (`gateway_ref`, Ereignis `wish_new`, Abgleich), es gibt also nie ein Doppel. Der Vermerk steht in der Pforte in der Tabelle `workshop_wishes` (ohne Fremdschlüssel, ohne Schemaschritt) und kommt als `entered_by_workshop: true` zur Gast-Seite. Neuer Schalter `guest_gateway_wish_for`, Routen `GET gateway/wish-guests` und `POST gateway/guests/<id>/wish` (nur Admin), Modul `lib/gateway/gateway-wish-for-guest.js`. Tests: `tests/gateway-wish-for-guest-test.mjs`, `tests/wish-for-guest-app-test.mjs` (mit der echten alten Pforte de46a934 als Gegenprobe).

## 16.12.2026: Neuer Einladungslink, Projekt springt auf „Fertig“, Fragen nach dem Annehmen

### Das musst du tun
- **Meist nichts.** Aktualisiere App und Gast-Pforte zusammen, wie bei jedem Update. Das Update benennt Dienst und Einstellungsdatei der Gast-Pforte selbst um.
- **Neue Namen der Gast-Pforte im Dienstmanager.** Unter Linux heißt der Dienst jetzt `layerholm-gateway` (vorher `layerholm-pforte`), unter Windows `LayerholmGateway` (vorher `LayerholmPforte`). Die Einstellungsdatei heißt `gateway.env` (vorher `pforte.env`). Das Update legt von der alten Dienstdatei und der alten Einstellungsdatei je eine Kopie daneben (`.vor-umbenennung`). Gehst du zur vorigen Fassung zurück, stellt der Rückweg die alten Namen wieder her. Gäste merken nichts, die Gast-Seiten und Links bleiben gleich.
- **Neue Namen der Schalter und Skripte.** `install.sh` nimmt `--rollback`, `--remove`, `--keep-data` und `--yes` (vorher `--zurueck`, `--entfernen`, `--daten-behalten`, `--ja`). Das Proxmox-Skript heißt `proxmox-install.sh`, das HTTPS-Skript `https-setup.sh`, das Windows-Rückweg-Skript `rollback-windows.ps1`. Mit einem alten Namen läuft alles wie bisher; das Skript nennt dir den neuen Namen. Unter *Mehr › Status › Alte Namen* siehst du, welche alten Namen noch benutzt werden.
- **Eigene Skripte und Notizen anpassen.** Rufst du `install.sh` mit Schaltern auf, nimm die neuen Namen. Die alten gelten bis zur übernächsten Fassung weiter.
- **Weitere Schalter heißen jetzt englisch.** Bei `install.sh` und `proxmox-install.sh` setzt du `YES=1` statt `JA=1`, beim Proxmox-Skript `PACKAGE` statt `PAKET`; `gateway-https.sh` kennt `--dry-run` statt `--trocken`. Auf Windows heißen die Schalter von `start-windows`, `uninstall-windows` und `rollback-windows` jetzt `-Data`, `-Library`, `-NoAutostart`, `-NoBrowser`, `-NoDialog`, `-Setup`, `-Yes`, `-KeepData`, `-RemoveNode`, `-Check`, `-NoPrompt` (vorher `-Daten`, `-Bibliothek`, `-KeinAutostart`, `-KeinBrowser`, `-KeinDialog`, `-Einrichten`, `-Ja`, `-DatenBehalten`, `-NodeEntfernen`, `-Pruefen`, `-KeineFrage`). Die alten Namen funktionieren weiter, zeigen einen Hinweis und stehen unter *Mehr › Status › Alte Namen*. Eine Verknüpfung oder ein geplanter Task mit den alten Schaltern läuft also unverändert. Der Autostart-Eintrag von Windows bleibt mit Absicht in der alten Schreibweise, damit auch eine ältere Fassung ihn versteht.
- **Neue Namen der Pforte auf dem Server.** Benutzer und Datenordner heißen unter Linux jetzt `layerholm-gateway` und `/var/lib/layerholm-gateway` (vorher `layerholm-pforte`), die Dateien darin `gateway.db` und `sync-key.json`. Das Update benennt alles um, Gäste und Daten bleiben, und `install.sh --rollback` stellt die alten Namen wieder her. Wer die Pforte in einer HA-Sicherung oder in eigenen Skripten anspricht, nimmt die neuen Namen. Im Add-on heißt die Option jetzt `guest_gateway`; ist `gast_pforte` gesetzt, gilt es weiter. Gäste bleiben angemeldet.

### Das ändert sich für dich
- **Hilfe beim Code der Zwei-Faktor-Anmeldung.** Auf der Anmeldeseite der Gäste klappt unter dem Code-Feld „Code nicht gefunden?“ auf. Dort steht: Such im Passwort-Manager nach „Layerholm“ (iPhone: App „Passwörter“, Android: Google Passwortmanager, sonst zum Beispiel Bitwarden oder 1Password). Sonst hilft ein Ersatzcode. Ist *Zugang zurücksetzen* eingeschaltet, kommt als dritter Punkt der Link der Werkstatt dazu. Auf der Einrichtungsseite sagt ein Satz unter dem Knopf, dass das Handy den Code dort speichert, wo es den Link öffnet, und dass du später nach „Layerholm“ suchst. Das gilt auch beim Zurücksetzen.
- **Neu: Zugang zurücksetzen für Gäste.** Hat ein Gast sein Passwort oder seinen Authenticator verloren, drückst du auf *Mehr › Gäste* bei seinem Namen auf **Zugang zurücksetzen**. Du bekommst einen Link, der 24 Stunden und einmal gilt, und gibst ihn selbst weiter. Die Pforte verschickt nichts. Der Gast legt damit ein neues Passwort fest und richtet bei Bedarf den Authenticator neu ein. Bis er den Link benutzt, gilt sein alter Zugang. Danach gelten altes Passwort, alter Authenticator und alte Ersatzcodes nicht mehr, und er ist überall abgemeldet. Name, Wünsche, Nachrichten und Dateien bleiben. Auf der Anmeldeseite der Pforte steht ein Hinweis, dass die Werkstatt einen Link schickt. Die Funktion ist ab Werk aus: Du schaltest sie unter *Einstellungen › Funktionen* ein (Gast-Pforte: Zugang zurücksetzen). Eine ältere Pforte kennt sie nicht, dann meldet die App, dass du die Pforte aktualisieren musst. Der Notfall-Knopf „Pforte sperren“ beendet offene Links, ebenso Sperren oder Löschen des Gasts.
- **Status warnt vor beiseitegelegten Spalten und Einstellungen.** Hast du zur vorigen Fassung zurückgewechselt und danach wieder aktualisiert, kann Layerholm alte Daten beiseitelegen, statt sie zu überschreiben. Unter *Mehr › Status* siehst du das jetzt mit einer kurzen Anleitung, was du prüfst und wie du es löschst. Bisher stand dort nur der Hinweis auf Tabellen.
- **Neu: Befehl `--encryption-off`.** Ist der Schlüssel der Sicherungs-Verschlüsselung unbrauchbar und braucht der Start einen Stand für den Umstieg auf die englischen Namen, startet Layerholm nicht und du erreichst den Knopf in der Oberfläche nicht. Der Befehl `node server.js --encryption-off` schaltet die Verschlüsselung dann bewusst aus, genau wie der Knopf „Verschlüsselung bewusst ausschalten“, mit demselben Eintrag im Protokoll. Er wirkt nur bei unbrauchbarem Schlüssel; bei gutem Schlüssel lehnt er ab und nennt den Weg über die Oberfläche (mit Passwort). Die Abbruchmeldung beim Start nennt den Befehl mit den Pfaden deiner Installation (Linux, Windows, Docker, Home Assistant); `--encryption-off --help` erklärt ihn. Die Aufrufe stehen in *INSTALLATION.md* und im Kapitel „Notfälle“. Auf echtem Windows, Docker und Home Assistant nicht geprüft. Zurückspielen und „Alles zurücksetzen“ bleiben bei unbrauchbarem Schlüssel gesperrt; die Meldung nennt beide Auswege.
- **Geändert: Platte voll beim Verschlüsseln eines Stands.** Gelingt es nicht, einen Stand zu verschlüsseln (vor Update, vor dem Umstieg der Namen, vor dem Rückweg, vor Zurückspielen, Einspielen und „Alles zurücksetzen“, vor dem Zusammenführen der Sorten), bricht der Vorgang ab. Layerholm löscht den unverschlüsselten Zwischenstand und nennt die Ursache, zum Beispiel „der Speicher ist voll“. Die laufende Fassung bleibt unverändert, und es entsteht nie eine Klartext-Datei, auch keine `.tmp`. Bisher blieb der Klartext-Stand liegen. Beim Zusammenführen der Sorten läuft der Start ohne das Zusammenführen weiter; der nächste Start versucht es wieder.
- **Geändert: Hinweis zum Belegarchiv.** Sind Verschlüsselung und Belegarchiv eingeschaltet, sagt *Einstellungen › Datensicherung* im Abschnitt Verschlüsselung in einem Satz, dass das Belegarchiv (Belege, Rechnungen, Kunden-CSV) nicht verschlüsselt ist und wo es liegt. Zugangsdaten stehen dort nicht.
- **Zwölf Spalten heißen jetzt englisch.** Das betrifft die Kundenart, Platz und Fach der Hotends, die Regeln der Lagerorte, die Kamera-Adresse, die Beleg-Zuordnung und den Wiege-Merker der Rollen. Im Alltag siehst du keinen Unterschied: Das Update benennt alles selbst um, der Rückweg zur vorigen Fassung auch. Im Daten-Export (ZIP) stehen die Kopfzeilen dieser Spalten jetzt englisch, `LIESMICH.txt` im ZIP zeigt, wie sie früher hießen. Eigene Skripte, die diese Felder an die API schicken, laufen mit den alten Namen weiter. Lesen sie die Felder aus den Antworten, brauchen sie die neuen Namen.
- **Spalten der Wünsche heißen jetzt englisch.** Das betrifft 24 Spalten rund um Wünsche, Nachrichten und Fotos der Gäste (Zweck, weitere Farben, Wunschtermin, Abholung, Termin, Verknüpfung mit der Gast-Pforte). Du siehst im Alltag keinen Unterschied, die Seiten zeigen dieselben Texte. Eigene Skripte, die `GET /api/wishes` lesen, finden die Felder unter den neuen Namen; beim Senden gelten die alten Namen (`zweck`, `farben_mehr`, `wunsch_bis`, `gesehen`) weiter. Zur vorigen Fassung kommst du wie immer über `install.sh --rollback` zurück. Kopierst du die alten Programmdateien von Hand zurück, ohne diesen Weg, startet die vorige Fassung nicht (Meldung: Tabelle `wish_messages` hat keine Spalte `von`); die Daten bleiben unverändert.
- **App und Gast-Pforte dürfen einzeln aktualisiert werden.** Die Reihenfolge ist jetzt egal: Eine neue App versteht eine alte Gast-Pforte und umgekehrt. Zusammen aktualisieren ist weiter der einfachste Weg.
- **Neuen Einladungslink schicken.** Hat sich ein eingeladener Gast noch nicht angemeldet, steht an seiner Zeile auf der Seite *Gäste* der Knopf „Neuen Link schicken“. Layerholm fragt nach, erzeugt dann einen frischen Link und sperrt den alten sofort. Du siehst ihn nur jetzt, mit den bekannten Knöpfen zum Teilen. Pro Gast gehen drei neue Links in der Stunde, insgesamt zwanzig. Der Vorgang steht im Protokoll.
- **Wunsch gedruckt, Projekt fertig.** Wird ein Wunsch „Gedruckt“, springt das Projekt dazu auf „Fertig“. Das gilt für den Knopf am Wunsch genauso wie für die Warteschlange und die Teile-Liste. Stellst du das Projekt danach zurück, bleibt es dort. Druckst du später nach, bleibt es auf „Fertig“, und die Wunschkarte sagt dir das.
- **Wunsch zurück auf „Angenommen“, Projekt zurück auf seine alte Stufe.** Setzt du einen gedruckten Wunsch zurück auf „Angenommen“, geht auch das Projekt auf die Stufe zurück, die es vor dem automatischen „Fertig“ hatte, etwa „In Druck“. Das gilt nur, wenn Layerholm das Projekt selbst auf „Fertig“ gesetzt hat und du die Stufe seitdem nicht von Hand geändert hast. Hängt schon eine Rechnung am Projekt, ist es bezahlt, übergeben oder abgeschlossen, bleibt es auf „Fertig“. Fügst du einen Nachdruck als neue Zeile hinzu, bleibt es wie oben beschrieben bei „Fertig“.
- **Frage oder Info auch nach dem Annehmen.** Du wählst am Wunsch auch nach „Angenommen“ und „Gedruckt“ zwischen *Frage* und *Info*, Vorgabe ist *Frage*. Der Wunsch bleibt, wo er ist. Der Gast sieht bei einer Frage „Antwort erwartet“, bis er schreibt.

### Behoben
- **Sicherungsliste bei 375 px lesbar.** In *Datensicherung* brach der Text neben „Download“ und „Zurückspielen“ wortweise um. Auf schmalen Bildschirmen stehen die Knöpfe jetzt unter dem Text. Bei breiten Bildschirmen ändert sich nichts.
- **Warntext bei unbrauchbarem Schlüssel steht nur noch einmal ausführlich da.** Der volle Text steht im Abschnitt Verschlüsselung der Seite Datensicherung. Die Warnliste, *Mehr › Status* und die Meldung nach „Jetzt sichern“ zeigen einen kurzen Satz mit beiden Auswegen und dem Ort.
- **Abbruch beim Verschlüsseln stürzte den Prozess ab.** Scheiterte das Schreiben (Platte voll), konnte ein unbehandelter Fehler Layerholm beenden. Jetzt meldet es die Ursache.
- **Foto „fertig“ der Abholung läuft nicht mehr über.** Ein großes Foto machte die Wunschkarte und die ganze Seite breiter als den Bildschirm, am Handy wie am PC. Das Bild passt sich jetzt der Breite der Karte an.
- **Der Dialog „Teile ändern“ behält ein Material, das nicht im Lager liegt.** Wünscht ein Gast ein Material, das du nicht führst, wählt der Dialog jetzt „anderes …“ und zeigt den Text des Gasts. Vorher stand dort „weiß ich nicht, bitte beraten“, und Speichern löschte das Material. Speichern ohne Änderung lässt Material und Farbe jetzt, wie sie sind.
- **Der Export „Alles als ZIP“ enthält keine Foto-Bytes mehr.** Die Tabelle `wish_images` brachte die Bilddaten als lange Zahlenliste mit, obwohl die LIESMICH sagt, dass Fotos fehlen. Spalten mit Binärdaten bleiben jetzt in allen Tabellen draußen.
- **Keine Sicherung mehr im Klartext, wenn der Schlüssel unbrauchbar ist.** Ist die Verschlüsselung der Sicherungen eingeschaltet und der Schlüssel fehlt oder ist beschädigt, hat Layerholm die Sicherung bisher still unverschlüsselt geschrieben. Jetzt bricht jeder Weg ab (Nachtsicherung, Sicherung von Hand, Komplettsicherung, Umzugspaket, Medienpaket, Kopie für Home Assistant, „Stand vorher“), schreibt keine Datei und meldet es. Die Meldung steht auf der Datensicherung, unter *Mehr › Status* und in der Warnung „Sicherung fehlgeschlagen“. Du richtest den Schlüssel dort neu ein oder schaltest die Verschlüsselung bewusst aus.

### Für Entwickler
- **G1: Feldnamen der Gast-Seiten englisch.** Die Seiten unter `gateway/public` und die Antworten der Gast-API (`guest-api.js`, `wish-api.js`) nutzen englische Namen (71 Paare in `gateway/lib/guest-names.js`). Seiten ohne Kopf `X-Guest-Dialect: en` bekommen weiter die deutschen Namen, ein offener Tab aus der Zeit vor dem Update läuft also weiter; Pfade, Datenbank und Sync bleiben gleich, die Auskunft (Art. 15) behält ihr deutsches Format. Tests: `gateway-guest-dialect-legacy-test.mjs`, `unit/guest-names.test.mjs`, `unit/guest-code-hint.test.mjs`.
- **B3: Sicherung, Umzug, Paket und Belegarchiv, Feldnamen englisch.** Rund 55 Namen der Anfragen und Antworten heißen englisch (`password`, `old_password`, `new_password`, `confirmed`, `plaintext_confirmed`, `media`, `receipts_missing`, `complete`, `levels`, `receipts_only_new`, `destination`, `receipts`, `customers`, `what`, `stored`, `save`, `local`, `only`; Antwort der Übersicht: `encryption.state`, `warnings`, `space`). Die alten Anfragefelder gelten weiter (Block `# B3` in `lib/http/field-aliases.tsv`, gezählt unter *Mehr › Status › Alte Namen*), die Antworten tragen nur die neuen Namen. Die Umzugsrouten laufen vor der Rechteprüfung: Der Alias gilt dort nur für angemeldete Admins. `lib/auth/backup-*` bleibt unverändert, `lib/backup/encryption-api.js` übersetzt an der Kante. Gespeicherte Einstellungen (`belegarchiv`, `komplett`, `backup_levels`) und Paketköpfe bleiben lesbar. Der Kopf der neuen Pakete trägt `device` und `receipts {mode, since, skipped}`, die Fassung davor liest beides nicht und spielt die Pakete vollständig zurück (`tests/b3-real-old-legacy-test.mjs`). Nach dem Update die Seite neu laden, sonst schickt ein offener Tab die alten Namen (sie gelten, werden aber gezählt).
- **F6: 54 interne Namen (50 Wörter) in `lib/db`, `mail`, `auth`, `library`, `profiles`, `power`, `util` englisch.** Es sind Objekt-Eigenschaften, die weder API noch Datenbank noch Datei noch Draht berühren, zum Beispiel `networkLock`, `keyRecord`, `savePassword`, `libraryOn`, `reasons`. Namen, die gespeichert werden oder reisen, bleiben für die D-, S-, B- und K-Pakete.
- **Zugang zurücksetzen.** Neue Befehle `access_reset_create`, `access_reset_revoke`, `access_reset_set` und Ereignis `account_reset` (gleiche Namen in beiden Mundarten, kein Protokollsprung; eine ältere Pforte antwortet 400 „Unbekannter Befehl“). Tabelle `reset_links` in der Pforte (nur Token-Hash, ohne Fremdschlüssel), Tabelle `gateway_reset_links` in der App (entsteht erst, wenn du die Funktion einschaltest; bei ausgeschalteter Funktion bleibt die Datenbank unverändert). Gemeinsame Regeln für Einladung und Reset stehen in `gateway/lib/access-rules.js`, der Reset-Weg in `reset-links.js` und `reset-redeem.js`, die App-Seite in `lib/gateway/gateway-guest-reset.js`. Tests: `gateway-reset-test.mjs`, `guest-reset-app-test.mjs`.
- **K1c: Verschlüsselungsfehler und `--encryption-off`.** `lib/core/write-failure.js` hält Ursache, HttpError (507 bei vollem Speicher, sonst 503) und `removeSure`; `beforeEncrypt` wirft und löscht den Klartext-Zwischenstand, `beforeStateCreate` und `currentSetAside` geben den Anlass weiter. Der Befehl steht in `lib/auth/encryption-off.js` und läuft früh in `server.js`. `varietiesMergeBlock()` sperrt das Zusammenführen der Sorten, wenn der Stand vorher fehlt. Zwei unbehandelte Promise-Fehler in `beforeEncrypt` und `packageOutput` sind behoben. `GET backup-plan` liefert `receipt_archive_plain`. Tests: `encrypt-fail-test.mjs` (Fehlerinjektion über `enospc-preload.mjs`), `encryption-off-test.mjs`, `backup-texts-test.mjs`, `backup-page-edge-test.mjs` (Edge, 375 und 1280 px, hell und dunkel).
- **J1: Einstellungsschlüssel der Waage und Geräte-Kennung englisch (`NAMES_VERSION` 10).** `scale_geraete`, `scale_lager`, `scale_leser_key`, `scale_stufe2`, `geraet_kennung` heißen `scale_devices`, `scale_stock`, `scale_reader_key`, `scale_level2`, `device_id`; in jedem Eintrag von `scale_devices` heißt `zuletzt` jetzt `last_seen` (`GET scale/rest` liefert es so). Umstieg über `SETTING_RENAMES` und `SETTING_SINCE`, der Teil für `last_seen` steht in `lib/db/values-json.js`; `--values-back` stellt Schlüssel und Feld wieder her, alte Sicherungen werden beim Zurückspielen umbenannt. Was die Waage sendet und liest, bleibt gleich (die Firmware kennt diese Schlüssel nicht). `PUT /api/settings` nimmt diese Schlüssel unter keinem Namen an (das war schon so; sie ändern sich nur über `PUT scale/config`). Der Leser-Schlüssel erscheint nirgends im Klartext. Test `tests/rollback-j1-real-old-test.mjs` gegen die echte vorige Fassung 67002280 und `tests/unit/names-j1-legacy.test.mjs`.
- **Überlaufprüfung in `tests/console-edge-test.mjs`.** Der Test prüft jede Seite bei 1280 und 375 px auch auf waagerechten Überlauf. Er misst `scrollWidth` gegen die eingestellte Breite, nicht gegen `innerWidth`: Mit `setDeviceMetricsOverride` und `mobile: true` wächst `innerWidth` bei 375 px mit dem Inhalt mit, ein Vergleich damit sieht den Überlauf nie. Eine Gegenprobe im Test (zu breites Element, 1600-px-Foto mit der Klasse `pa-foto`) belegt die Messung.
- **Wacklige Tests long-term und diagnosis: Ursache war der Port des Testservers.** `startServer` (`tests/helpers.mjs`) wählte mit `freePort()` einen Port und gab ihn wieder frei. Nahm ihn vor dem Start des Servers die Attrappe eines gleichzeitigen Tests (Moonraker, antwortet auf alles mit 200 und `{"result":{}}`), scheiterte der Server mit EADDRINUSE und der Test sprach mit der Attrappe: long-term sah leere Listen und „Druck erfasst (200)“, diagnosis sah fremde Anfragen (`POST /api/auth/setup`). Jetzt gilt der Server nur als bereit, wenn der eigene Prozess seine Startzeile für den Port ausgegeben hat; bei EADDRINUSE folgt ein neuer Port. Test: `tests/start-port-test.mjs` (mit altem Stand rot). `listen` steht neu unter `props_not_german` (Node-Aufruf, kein deutsches Wort).
- **Tests: Ports nie vorher freigeben und dann später belegen.** Dieselbe Lücke wie bei `startServer` steckte in der Pforten-Hilfe `start()` (jetzt: Bereit nur mit der eigenen Startzeile für genau diese Ports, bei EADDRINUSE neue Ports), in `names-rollback-circle` (läuft über `startServer`), `receipt-reader` und `gateway-version` (Port aus `listen(0)` im eigenen Prozess lesen), im Unit-Test `install-swap` (die Attrappe wählt ihren Port selbst und meldet ihn) und in `gateway-link`, `gateway-m4-clamd`, `camera-reason`, `gateway-test` (`fixedPort()` aus `tests/helpers.mjs`, außerhalb des Bereichs der ausgehenden Verbindungen). Test `ports-gateway-test` mit Gegenprobe.
- **B2: Waage und Etiketten, Feldnamen englisch.** In `lib/scale`, `lib/labels/nfc.js` und `public/scale*` heißen rund 50 Namen englisch (`state`, `result`, `job`, `scales`, `level2`, `stock`, `reader_key` …). Alte Feldnamen von `PUT scale/config` (`stufe2`, `lager`, `leser`, `renew_leser`) und `POST scale/rest` (`waage`) gelten weiter über `field-aliases.tsv`; Antworten tragen nur die neuen Namen. Was die Waagen-Firmware sendet oder liest, bleibt unverändert (`/api/scale`, `recent`, `pending`, `<id>/book`, `/api/spooltag/raw`), ebenso die Einstellungsschlüssel `scale_*` (kommen mit J1). Neuer Test `tests/scale-aliases-test.mjs`.
- **D1: Tabelle `unkosten` und zwei Spalten von `users` englisch.** `unkosten` heißt `overhead_contributions` (der Pfad `/api/unkosten` gilt weiter), `users.dauerhaft` heißt `permanent`, `users.kennwort_stark` heißt `password_strong`. `NAMES_VERSION` 5 mit Einträgen in `TABLE_SINCE` und `COLUMN_SINCE`; `--values-back` benennt für die vorige Fassung (Stand 4) zurück. Spalten und Einstellungen, die ein Rückweg beiseitegelegt hat (`<Name>_aside_<Datum>`), zeigt *Mehr › Status* jetzt mit einer Anleitung; `--drop-aside` löscht sie nach deiner Prüfung. Das `LIESMICH` im Export-ZIP führt umbenannte Blätter und Spalten als Liste „alt → neu“.
- **D2: zwölf Bestandsspalten englisch (`NAMES_VERSION` 6).** `customers.kundenart` heißt `customer_type`; `hotends.platz`, `platz_fach`, `wechsler`, `vermisst` heißen `tool_slot`, `slot_compartment`, `changer`, `missing`; `locations.materialien`, `nur_status`, `nur_zubehoer` heißen `materials`, `only_status`, `only_accessories`; `printers.kamera_url` heißt `camera_url`; `purchase_receipt_devices.beleg_id`, `inklusive` heißen `receipt_id`, `included`; `spools.wiegen_g` heißt `weigh_g`. Alle zwölf stehen in `COLUMN_SINCE` (Stufe 6), `VALUE_RENAMES` ist für `customers.customer_type` und `locations.only_status` nach den neuen Namen geschlüsselt. Die API antwortet nur mit den neuen Namen; die alten Anfragefelder stehen in `field-aliases.tsv` (Block D2, dauerhaft). Das Beleg-Feld `to.kundenart` in ausgestellten Rechnungen und das Feld `kundenart` der Mahnliste bleiben. `--values-back` benennt für die vorige Fassung (Stand 5) zurück. Das `LIESMICH.txt` im Export-ZIP führt die zwölf Spalten von selbst.
- **D3: 24 Spalten der Wünsche englisch (`NAMES_VERSION` 7).** `wishes` (Gast, „gesehen“, Farben, Zweck, Wunschtermin, Abholung, Termin, Foto vom fertigen Druck, Verknüpfung mit der Pforte), `wish_messages.von` und `pforte_id`, `wish_images.pforte_id` und `message_pforte_id`; die Liste steht in `tests/d3-columns.mjs`. Alle 24 stehen in `COLUMN_SINCE` (Stufe 7); `VALUE_RENAMES` ist für `guest_hint`, `appointment_by`, `appointment_state` und `wish_messages.sender` nach den neuen Namen geschlüsselt. Die dreizehn Pforten-Spalten legen die Module erst an, wenn die Anbindung läuft; sie entstehen jetzt unter den neuen Namen, also ohne leere zweite Spalte (R2). Die Leitung zur Pforte bleibt gleich (Protokoll 9 und 10, `shared/sync-names.js`); die Schlüssel im Inneren (`zweck`, `abhol_hinweis`, `termin_*`) und die Gast-Seiten der Pforte folgen mit S1 und G1. Die API antwortet mit den neuen Spaltennamen; die alten Anfragefelder stehen in `field-aliases.tsv` (Block D3, dauerhaft). Die Auskunft für Gäste, die Felder der Abholungs-Routen (`abholbereit`, `hinweis`, `termin`) und die Nachrichtenliste (`von`) behalten ihre Namen (B4). Der Index `wishes_pforte_ref` und der Schlüssel `pforte_ref` der Löschliste behalten ihren Namen (die Löschliste reist mit Sicherungen und alten Fassungen). Die vorige Fassung stoppt auf den neuen Namen ohne Rückweg schon beim Start (`wish_messages.von` fehlt); dabei legt sie sieben leere alte Spalten an, die das nächste Update beiseitelegt. Tests: `names-d3`, `backup-d3`, `field-aliases-d3-test`, `rollback-d3-real-old-test` (gegen 990044c9, mit Rückweg, R11 und Gegenprobe); `trash-old-names` kennt einen alten Wunsch.
- **K1: Einstellung `backup_encryption` und Paketkennung englisch (`NAMES_VERSION` 9).** Die Felder `an`, `schluessel`, `seit` heißen `enabled`, `key`, `since`; in `layerholm-migration.json` heißt `art` jetzt `kind` (Lesen weiterhin auch mit `art`). Die deutschen Felder schreibt die App als Echo mit (`lib/auth/backup-setting.js`), damit die vorige Fassung (3a3fd5ed) die Verschlüsselung nicht als „offen“ sieht und nie unverschlüsselt sichert: Mit Rückweg (`--values-back`) steht die Einstellung wieder genau in alter Form; ohne Rückweg liest und schreibt die alte Fassung über das Echo weiter mit demselben Schlüssel, und ändert sie Passwort oder Schalter, gewinnen beim nächsten Start ihre deutschen Felder. Das Medienpaket dieser Fassung lehnt die vorige Fassung ab (ohne `art` hält sie es für ein Datenbankpaket; 400, nichts wird ersetzt), Nacht-, Komplett- und Umzugspakete liest sie weiter. Der Schlüssel steht nirgends im Klartext (Log, Status, Fehler, Export, Umzugspaket). Keine Anfragefelder betroffen, deshalb kein Block K1 in `field-aliases.tsv`. Tests: `names-k1`, `rollback-k1-real-old-test` (gegen 3a3fd5ed, echte Sicherungsläufe, mit Gegenproben), `package-kind-real-old-test`.
- **S1: Schlüssel der Wünsche zwischen App und Pforte englisch (innen).** Die 21 Schlüssel `wunsch`, `titel`, `anzahl`, `farben`, `teile_fertig`, `abholung`, `termin_tag`, `foto_vom_fertigen_druck` und weitere heißen in App und Pforte innen wie in Protokoll 10 (`wish`, `title`, `quantity`, `colors`, `parts_done`, `pickup`, `appointment_day`, `finished_print_photo`); Protokoll 9 übersetzt an der Grenze, der Draht bleibt gleich. Gespeicherter Text `wishes.gateway_sent`, Spalten der Pforte, Gast-Schnittstelle und Gast-Auskunft behalten ihre deutschen Namen. Tests: `sync-names-s1` (Tabelle gegen Code, Gegenproben), `sync-protocol-s1-test` (vier Paare und Wechsel im Betrieb gegen 0d88cf96).
- **S2: Schlüssel der Konten und Gäste zwischen App und Pforte englisch (innen).** 29 Schlüssel (`konto_id`, `konten`, `einladungen`, `adresse`, `gesperrt`, `dauerhaft`, `laeuft_ab_am`, `sitzungen`, `anmeldeprotokoll`, `zaehler`, `selbst`, `abgelaufen` und weitere) heißen in App und Pforte innen wie in Protokoll 10 (`account_id`, `accounts`, `invitations`, `address`, `blocked`, `permanent`, `expires_at`, `sessions`, `login_log`, `counters`, `self`, `expired`); Protokoll 9 übersetzt an der Grenze, der Draht bleibt gleich. Gespeichert bleiben die deutschen Namen byte-gleich: Ereignistexte der Pforte (`events.payload`), Kapseldatei, Zähler der Löschliste und des Löschprotokolls. Pforten-Spalten, Gast-Schnittstelle, Gästeliste der App (B4), Felder der Einstellungen und die Werte der Ereignisse (S4) behalten ihre Namen. Neu in der Tabelle: `redeemed_at`. Tests: `sync-names-s2` (Tabelle gegen Code, gespeicherte Texte, Geheimnisse im Protokoll, Gegenproben), `sync-protocol-s2-test` (vier Paare und Wechsel im Betrieb gegen 65eb403a), `sync-protocol-s2-counter-test`.
- **D4: Gast-Pforte in der App-Datenbank englisch (`NAMES_VERSION` 8).** 24 Spalten von sieben Tabellen heißen englisch (`gateway_guests`, `gateway_deletion`, `gateway_deletion_log`, `gateway_block_pending`, `gateway_delete_pending`, `gateway_delete_times`, `gateway_inquiry_open`), dazu die Tabellen `pforte_dateien` → `gateway_files` (6 Spalten) und `pforte_geloescht` → `gateway_deleted` (1 Spalte); die Liste steht in `tests/d4-columns.mjs`. Die Tabellen stehen in `TABLE_SINCE`, die Spalten in `COLUMN_SINCE` (Stufe 8). Alle Erzeugungstexte der Module nutzen die neuen Namen, damit nach dem Umstieg keine leere zweite Spalte und keine zweite Tabelle entsteht (R2). Gäste, Fristen und offene Löschungen bleiben über Update und Rückweg gleich; ein Gast in der Löschwarteschlange wird nach dem Update noch gelöscht. Die Leitung zur Pforte und die Pforten-Datenbank bleiben unverändert (`sync-protocol-combos`, `sync-protocol-switch` und alle Pforten-Tests grün). Die Antworten von `GET gateway/status` (`loeschung_offen`: `kind`, `app_part`, `since`, `attempts`, `last_error`) und `GET gateway/deletion-log` (`time`, `kind`, `account_no`, `gateway`, `app`, `listed`, `notice`) tragen die neuen Namen. Alte Anfragefelder gibt es dazu nicht, deshalb steht kein Block D4 in `field-aliases.tsv`. Die Gästeliste (`einladung_bis`, `laeuft_ab_am`, `dauerhaft`, `angelegt_am`) und die Anfragefelder `dauerhaft` und `konto_tage` behalten ihre Namen (B4), ebenso der Index `wishes_pforte_ref`, der Schlüssel `pforte_ref` der Löschliste und `wish_messages.art`. Die vorige Fassung (0cbcaba7) startet auf den neuen Namen ohne Rückweg, weil die Gast-Pforte dann aus ist; sie legt nur die leere Spalte `gateway_guests.konto_tage` neben `account_days` an, die das nächste Update beiseitelegt. Mit eingeschalteter Pforte scheiterten ihre Abfragen an den fehlenden alten Spalten (nicht getestet); dafür gibt es den Rückweg. Tests: `names-d4`, `backup-d4`, `rollback-d4-real-old-test` (gegen 0cbcaba7, mit Rückweg, R11 und Gegenprobe).
- **F1: interne Namen der Pforte englisch.** In `gateway/lib/*` heißen rund 95 Optionen, Methoden und Felder englisch (zum Beispiel `fileIds`, `requireTotp`, `eventPage`, `createWish`, `tally`). Sie gehen nie über die Leitung und nie in die Pforten-Datenbank; die Pforte verhält sich nach außen gleich.
- **B5: Bestand, Drucker und Kamera, Feldnamen englisch.** Die Antworten von `printer/live` (`known_hotends`, `hotend_questions`, `changer[]` mit `compartment`, `occupied`, `at_head`, `runtime_h`, `change_running`), `printer/list` (`tools[].compartments`), `printer/jobs` (`auto_reasons`), `GET calib?spool=` (`variety`, `spool`, `sheet`), `GET accessories` (`purchases`, `categories`, `counts.stock_value`), `POST labels/create` (`created`, `existing`), `timelapse/status` (`image_errors_running`, `last_dropout`) und der Dateianalyse (`tool`, `tool_name`) tragen nur noch englische Namen. Alte Anfrage-Felder gelten weiter und werden unter *Alte Namen* gezählt: `aktion` an `POST printer/ams-open`, `antwort` an `POST printer/hotends/remaining`, `lager` an `POST labels/create` (Block `# B5` in `field-aliases.tsv`). Die Datenbankspalten (`hotends.platz`, `platz_fach`, `wechsler`, `vermisst`, `printers.kamera_url`) und die Halterungsoptionen der Fachschilder bleiben. Die MCP-Werkzeuge lesen keines dieser Felder. Behoben nebenbei: die Platzwahl im Hotend-Dialog las `werkzeuge` statt `tools` und zeigte deshalb keine Plätze.
- **P0d: Grundlage für englische Sync-Namen im Inneren.** In `shared/sync-names.js` (und der gleichen Kopie in der Pforte) listet `INTERNAL_ENGLISH` die Schlüssel, die innen schon englisch heißen; die Leitung bleibt gleich (Protokoll 9 und 10). Ohne Eintrag ändert sich nichts. Neu: `keysToWire9`, `keysFromWire9`, `keyNames` (prüft, dass die englische Spalte eindeutig bleibt), `keyNamesProblems`; Test `tests/unit/sync-names-internal.test.mjs`.
- **P0a: Rückweg der Namen in Stufen.** Spalten, Tabellen und Einstellungsschlüssel tragen künftig die `NAMES_VERSION`, die ihren neuen Namen einführt (`COLUMN_SINCE`, `TABLE_SINCE`, `SETTING_SINCE` in `lib/db/names-migration.js`; ohne Eintrag gilt die erste Stufe). `names-rollback.js --values-back` benennt alles zurück, was die vorige Fassung noch nicht kennt (`lib/db/names-steps.js`): eine Transaktion, vorher die Sicherung `vorher-rueckweg-….db`, Papierkorb-Einträge und `user_version` ziehen mit. Stehen alter und neuer Name nebeneinander, bleibt der alte als `<name>_aside_JJJJMMTT` beiseite und nichts wird überschrieben. `install.sh --rollback` und `rollback-windows.ps1` brauchen keine Änderung, weil sie bei „nichts nötig“ ohnehin `--values-back` rufen. Die Tabellen sind noch leer; kein echter Name ändert sich. Tests: `names-steps-back` (Attrappen mit NAMES_VERSION 3, 4, 5) und `rollback-steps-real-old-test.mjs` (echte vorige Fassung).
- **E1e: Schalter-Schlüssel englisch.** Die Schlüssel in `ui.features` (`inventur`, `wuensche`, `gastpforte` …, 134 Stück) heißen englisch (`stocktake`, `wishes`, `guest_gateway` …); die eine Tabelle steht in `lib/core/feature-names.js`. Das Update zieht die gespeicherten Schlüssel um (`NAMES_VERSION` 4, Teil von `valuesRename` in `values-json.js`, auch beim Einspielen alter Sicherungen); `names-rollback.js --values-back` setzt sie zurück, wenn die vorige Fassung `NAMES_VERSION` 4 nicht kennt. `PUT /api/settings` nimmt alte Schlüssel bis zur übernächsten Fassung weiter an, gibt neue zurück und zählt alte unter *Mehr › Status › Alte Namen*. Hash-Routen, QR-Kurzpfade und die Felder von `features_set` an die Gast-Pforte bleiben (Sync-Dialekte 9 und 10 unverändert). Behoben nebenbei: `raise3d` (Ziffer im Schlüssel) wurde beim Speichern verworfen. Tests: `feature-names`, `feature-keys-api`, `rollback-feature-keys-real-old` (gegen c739183e).
- **Windows, echter Test (mwin): Rückweg zur Pforte vor 16.12.2026.** `rollback-windows.ps1` gab dem alten Dienst `LayerholmPforte` keine Rechte auf den zurückbenannten Ordner `Layerholm-Pforte` (die Rechte gingen an den Ordner der neuen Dienstdatei, den es nicht mehr gab); die alte Pforte lief nicht an („Schlüsseldatei fehlt“). Jetzt bekommt der Ordner aus der Dienstdatei des eingesetzten Dienstes die Rechte. Außerdem legte `layerholm.iss` bei jedem Update einen weiteren gleichen Verbots-Eintrag für `LayerholmGateway` auf dem Datenordner und `library` an; vorher wird der alte entfernt.
- **P0c: Alte API-Feldnamen.** Die Tabelle `lib/http/field-aliases.tsv` (Route, alt, neu, Ort `body`/`deep`/`query`, Dauer) und `lib/http/field-aliases.js` schreiben alte Feldnamen in Anfragen (Körper, Query, auf Wunsch verschachtelt) auf die neuen um, bevor ein Handler sie liest: `fieldAliasBegin` in `request-chain.js` nach Anmeldung und Rechteprüfung, `fieldAliasBody` in `readBody`. Sind alt und neu da, gilt neu. Jede Nutzung zählt unter *Mehr › Status › Alte Namen* (`Feld <Route>: <alt>`), die Logzeile kommt höchstens einmal je Feld und Stunde. Antworten tragen nur neue Namen. Geräte-Wege (Waage, Chip-Leser) und Anfragen ohne Anmeldung werden nicht umgeschrieben. Noch keine echte Umbenennung; die B-Pakete tragen ihre Zeilen ein. Tests: `field-aliases` (Unit und `tests/field-aliases-test.mjs` mit Probezeilen über `LAYERHOLM_FIELD_ALIASES_FILE`, nur für Tests).
- **B1: Diagnose-Aufzeichnung mit englischen Feldnamen.** `GET /api/diagnosis/<id>` antwortet mit `state`, `seconds`, `entries`, `discarded`, `file_name`; `POST …/start` nimmt `seconds` (der alte Name `sekunden` gilt weiter und wird unter *Alte Namen* gezählt). Die Diagnose-Datei hat `format_version` 2 mit englischen Schlüsseln (`printer`, `adapter_settings`, `recording`, `entries` …); Dateien der Version 1 bleiben lesbar beschrieben in `docs/architecture.md`.
- **Reste der E1b3-Umbenennung in der Oberfläche.** Zehn Beschriftungen zeigten den gespeicherten englischen Wert: `MAIL_JOB_STATUS.done` (mail.js), die Kachel `installed` in `NOZZLES_FILTER` (nozzles.js), der Status in der Hotend-Auswahl am Drucker (printer.js), die Kacheln „neu“/„angebrochen“ im Lager (stock.js), Rollenzeilen in Inventur, Druck-Erfassung und Rollenkarte, und zwei Antworten des Telegram-Bots (bot-stock.js). Test `visible-labels` sucht solche Stellen in `public/*.js` und `lib/bot`, mit Gegenprobe. `changelog-shape` prüft, dass kein Punkt mitten in einer Zeile beginnt.
- **E2-Rest: interne Objektschlüssel englisch.** Schlüssel, die nur zwischen Modulen und Tests weitergereicht werden (Abhängigkeiten wie `nowSec`, `filesFolder`, `guestRemove`, `functionAn`, `invoiceMod`, `costsNewCompute` und rund 35 weitere, etwa `completeStatus`, `packageImport`, `getTimelapse`), heißen wie ihr bisheriger Alias. Nur Namen im Code, keine Zeichenketten, nichts, was über API, Sync oder Datenbank geht.
- **E2-Rest: Schalter `--drop-aside`.** `names-rollback.js --aside-loeschen` heißt `--drop-aside` (Hinweise und `INSTALLATION.md` nennen den neuen Namen). Der alte Name gilt über `legacy-flags.js` weiter, mit Hinweis und Vermerk in `legacy-names.tsv`. Test `e2-flags` mit Gegenprobe.
- **E2-Rest: Windows-Datenordner der Gast-Pforte `Layerholm-Gateway`.** Das Setup (`layerholm.iss`: `GetGatewayDir`, `GatewayDirMove`, `GatewayDirBack`) benennt `C:\ProgramData\Layerholm-Pforte` nach dem Sichern der Programmdateien um; gelingt das nicht, bleibt der alte Ordner in Gebrauch. `rollback-windows.ps1` (`Sync-GatewayDir`) und der Rückroll im Setup geben der vorigen Fassung ihren Namen zurück, je nachdem, welchen Namen ihre Dienstdatei trägt. Nicht auf echtem Windows getestet: Quelltext-Test `windows-gateway`, Attrappen-Test `windows-rollback` mit Gegenprobe.
- **E2-Rest: Datendateien englisch.** Rückweg-Fix vom selben Tag: `install.sh --rollback` fragte zuerst `--check`; bei „nichts nötig“ blieben Löschliste und Zertifikate unter dem neuen Namen, die vorige Fassung lief ohne sie (im Testcontainer gefunden). Jetzt benennt der Schritt `--values-back`, den Linux und Windows bei jedem Rückweg ohne Zurückspielen aufrufen, sie zurück. `loeschliste.json` (samt `.vorher.json` und `.log`) heißt `delete-list.json` (`delete-list.before.json`, `delete-list.log`), `drucker-zertifikate.json` (samt `.vorher`) heißt `printer-certificates.json` (`.before`). Der Start benennt um (`E2_FILES` in `lib/core/data-names.js`), der Code liest die alte Datei, wenn nur sie da ist. Der Rückweg (`names-rollback.js`, `filesUnknownTo`) benennt sie zurück, wenn die vorige Fassung die neuen Namen nicht kennt, auch ohne Zurückspielen der Datenbank. Test `e2-data-files` mit Gegenprobe.
- **F3: Belegarten englisch.** `invoices.type`, das Feld `type` im eingefrorenen Beleg (`invoices.data`) und die Art der Mail-Textbausteine heißen `invoice`, `credit_note`, `cancellation`, `quote` (vorher `rechnung`, `gutschrift`, `storno`, `angebot`). Der Umstieg läuft in der Namen-Transaktion (`NAMES_VERSION` 3, vorher Sicherung) und ändert in `invoices.data` nur dieses eine Feld (`json_set`); Archiveinträge (`receipt_archive_files`, Prüfsumme über die PDF-Bytes) und ZUGFeRD-Typcodes 380/381 bleiben, PDF und XML eines alten Belegs sind danach gleich. Alte Papierkorb-Einträge und Sicherungen lesen sich über `newValue`/`docType` weiter; die Auskunft für Kunden (`infoReceipts`) nennt weiter die deutschen Wörter. Der Rückweg `--values-back` setzt bei vorigem Stand 2 nur die Belegarten zurück (`VALUE_SINCE`), bei Stand 1 alles. Tests: `invoice-types-legacy.test.mjs`, `rollback-invoice-types-real-old-test.mjs` (echte Fassung 5f7b0950 per `git archive`, mit Gegenprobe). Der Wert `mahnung` des Mahnbriefs wird nie gespeichert und bleibt.
- **R32 E1c-b: Bezeichner im Server englisch.** Die letzten 143 deutschen Namen von Funktionen, Konstanten und Variablen in `lib/`, `gateway/lib/`, `shared/` und den Tests sind englisch (zum Beispiel `sellingPrice`, `colorDistanceHex`, `usageKindOf`, `startListening`); der Zähler `german-names` steht auf 0. Die vom Server erzeugten Skripte für den Browser (`/gen/rules.js`, `/gen/features.js`) tragen die neuen Namen, `public/` ist nachgezogen. Schlüssel von Objekten (zum Beispiel `{ verarbeite: handleEvent }`) behalten vorerst ihren Namen. Werkzeug-Schalter: `names-rollback.js` nimmt `--previous`, `--check` und `--yes`, `gateway/server.js` nimmt `--create-key` und `--check-separation`, `shared/sync-check.mjs` nimmt `--write`. Die alten Namen (`--vorige`, `--pruefen`, `--ja`, `--schluessel-erzeugen`, `--trennung-pruefen`, `--schreiben`) gelten weiter und nennen den neuen Namen; `names-rollback.js` schreibt dazu eine Zeile nach `legacy-names.tsv` (*Mehr › Status › Alte Namen*, `lib/core/legacy-flags.js`). `install.sh` und `rollback-windows.ps1` lesen das Werkzeug der Fassung, die sie aufrufen, und schicken einer älteren die alten Schalter, damit der Rückweg bleibt. Verhalten, gespeicherte Werte, JSON-Felder und Texte blieben gleich. Test `e1cb-flags` und `windows-rollback` mit Gegenprobe.
- **Rückweg bringt die gespeicherten Werte und die Pforten-Datenbank mit.** `names-rollback.js --values-back` setzt Werte, DEFAULTs und Papierkorb in einer Transaktion zurück, wenn die vorige Fassung `NAMES_VERSION` 2 nicht kennt (`previousNamesVersion`); `server.js --names-back-for <vorige Pforte>` setzt Schema 6 auf 5 zurück, wenn die vorige Pforte nur 5 liest. `install.sh` (`--rollback`, `roll_back`) und `rollback-windows.ps1` rufen beides mit dem NEUEN Code auf, bevor die vorige Fassung startet. Tests: `values-back-legacy.test.mjs`, `rollback-values-real-old-test.mjs` (echte Fassung 07d2fcbf per `git archive`, mit Gegenprobe), Fälle in `install-rueckweg` und `windows-rollback`. `listLocal` lässt eine Datei aus, die zwischen Auflisten und Abfragen verschwindet (Linux-Lauf von `setup-code-test.mjs`, `network-target-list.test.mjs`).
- **R32 E1b3: gespeicherte Werte und Tabellen der Gast-Pforte englisch.** App-Datenbank: Statuswerte, Rollen, Stufen und Arten stehen englisch (`spools.status` `new/opened/empty`, `users.role` `workshop/view/guest`, `projects.stage` `request/quote/printing/finished/delivered`, `wishes.status` `new/changed/query/accepted/printed/collected/rejected/withdrawn` und die übrigen Spalten der Tabelle in `lib/db/values-migration.js`). Der Umstieg läuft in der Versions-Transaktion der Namen (`NAMES_VERSION` 2, vorher Sicherung), schreibt auch die `DEFAULT`-Werte der Spalten um und ist ohne Rest wiederholbar. Ein Zurückspielen alter Sicherungen (`trash.js`) und der Rückweg (`names-rollback.js`, über `oldValue`) übersetzen die Werte mit. Pforte: Schema 6 mit englischen Tabellen, Spalten und Werten (`events`, `heartbeat`, `accounts`, `invitations`, `sessions`, `wishes`, `messages`, `files` …), Umstieg beim Start in einer Transaktion mit Kopie `.before-names`; `server.js --names-back` stellt Schema 5 an Ort und Stelle wieder her, die alte Pforte lehnt Schema 6 ab. Draht: Protokoll 10 trägt englische Werte, Protokoll 9 deutsche; die Übersetzung steht in `shared/sync-names.js` (`valuesToEnglish`, `valuesToGerman`), beide Kopien gleich. **Nicht umgestellt**: `invoices.type` und `data.type` der Belege (gespeicherte Rechnungen, Archivkopien, E-Rechnungen), berechnete Anzeigewerte (Rechnungsliste, Diagnose, Sicherungszustand), Laufzeitwerte und Texte der Oberfläche. Tests: `values-migration-legacy.test.mjs` (je Fall Gegenprobe und Abbruch nach jedem Schritt), `gateway-db-names.test.mjs`, `gateway-names-real-old-test.mjs` (gegen die echte alte Pforte aus `git archive`), `sync-protocol-combos-test` und `sync-protocol-switch-test` für alle Paarungen.
- **Sicherungskopie der Pforte ohne Kopierbefehl.** `backupBefore` (`gateway/lib/db-names.js`) schreibt die Kopie vor dem Umstieg mit `VACUUM INTO` statt `fs.copyFileSync`. Der Kopierbefehl ruft `fchown` auf; der Filter `SystemCallFilter=~@privileged` im Dienst beendet die Pforte dann mit SIGSYS (im Testcontainer beim echten Update gefunden). Test `gateway-syscall-filter` verbietet Kopier- und chown-Aufrufe im Pforten-Code.
- **R32 E1b2: Sync-Protokoll 10 mit englischen Namen.** Pfade (`/sync/events`, `/sync/command` …), Befehls- und Ereignisnamen (`account_create_invitation`, `wish_new` …), Felder und Kopfzeilen zwischen App und Gast-Pforte sind englisch; Protokoll 9 (deutsch) bleibt daneben gültig. Eine Tabelle (`shared/sync-names.js`, Kopie in `gateway/lib/`) übersetzt an der Grenze, innen bleibt alles deutsch. Die neue Pforte (0.10.0) nimmt 9 und 10 an und antwortet im Dialekt der Anfrage, die neue App beginnt mit 10 und fällt bei einer alten Pforte auf 9 zurück (und wechselt nach deren Update wieder). Der Dialekt folgt dem unterschriebenen Pfad, übersetzt wird nach der Signaturprüfung, die Versionsprüfung bleibt hinter der Signatur. `GET api/gateway/status` nennt `protocol`. Tests: `sync-names`, `sync-dialect` (Unit), `sync-protocol-combos-test.mjs` und `sync-protocol-switch-test.mjs` (echte Prozesse, alter Stand aus Git, aufzeichnender Proxy `tests/wire-recorder.mjs`). Gespeicherte Statuswerte und deutsche Tabellen der Pforte folgen später.
- **R32 E1d.** Die Bezeichner der Browser-Skripte (`public/`) und der Gast-Seiten (`gateway/public/`) sind englisch (Funktionen, Konstanten, Variablen, Parameter; rund 1 740 Namen). Texte, Hash-Routen, gespeicherte Werte und JSON-Felder blieben unverändert. Der Zähler deutscher Bezeichner steht in beiden Bereichen auf 0.
- **R32 E1a.** `layerholm/pforte/` heißt `layerholm/gateway/` (Dateien in `public/` englisch, Seiten-URLs unverändert). `install.sh`: `gw_umstellen` gleicht Dienst, Dienstdatei und `gateway.env` an den vorhandenen Programmordner an (gateway/ oder pforte/), in beide Richtungen, auch bei `rueckrollen` und `--rollback`. Windows: `PforteDienstEntfernen` und `PforteDienstWiederEinrichten` kennen beide Dienstnamen; die alte Hülle `layerholm-pforte-dienst.exe` bleibt für den Rückweg liegen; die Setup-Aufgabe heißt weiter `pforte`, damit gemerkte Auswahl und Update funktionieren.
- **Dienst-Ergänzungen ziehen mit um.** `install.sh` nimmt beim Umbenennen der Gast-Pforte den Ordner `layerholm-pforte.service.d` (z. B. aus `systemctl edit`) zu `layerholm-gateway.service.d` mit und beim Rückweg zurück; gibt es beide, gilt der neue (Hinweis). Gefunden beim echten Update auf einem Test-Container. `tools/build-packages.mjs` brach nach E1a am Template der Weiterleitung `proxmox-installieren.sh`; `tests/unit/tools-syntax.test.mjs` prüft jetzt jedes Skript in `tools/` mit `node --check`.
- **Alte Namen sichtbar.** `alte_namen_merken` (install.sh) und die Weiterleitungen `zurueck-windows.ps1`, `https-einrichten.sh`, `proxmox-installieren.sh` schreiben nach `<Datenordner>/legacy-names.tsv`; `legacyUseReport(dataDir)` liefert sie als `legacy_use.scripts`. Die Statusseite zeigt sie.
- **GitHub-Aufbau.** `repository.yaml` liegt in der Wurzel, `CONTRIBUTING.md` ist englisch, `REFACTOR.md` ist `docs/refactor.md`, `anleitung/` ist `booklets/`, `waage/` ist `scale/`, `docs/recht/` ist `docs/legal/`, die Dateien in `docs/` haben englische Namen. PDF-Namen und `public/handbuch.pdf` bleiben.
- **Tests.** `install-gateway` (Block E1a), `install-switches`, `script-old-names`, `ha-repository`, `windows-gateway`, `windows-rollback`, `legacy-use-test`, jeweils mit Gegenprobe.
- **R32 E1b (Teil 1).** Gast-Pforte: `gateway.db`, `sync-key.json`, `separation.json`, `files/`, Cookie `gateway_session`, Log-Kennung `gateway`; `data-names.js` der Pforte benennt beim Start per `rename` um (beide da: der neue gilt, der alte bleibt, laute Meldung), `server.js --names-back` stellt die alten Namen für einen Rückweg her. Schlüsseldateien tragen `key` und `schluessel` (gleicher Wert), Leser nehmen beide. Alte Cookies gelten weiter und werden beim nächsten Aufruf getauscht. `install.sh`: `gw_namen_ausrichten` richtet Ordner, Benutzer (`usermod -l`, gleiche Nummer), Dateien und `gateway-key.json` nach dem `User=` der Dienstdatei der Pforte im Programmordner aus, im Update und im Rückweg. Docker: Benutzer `gateway` mit Nummer 10100, `--create-key` benennt beim Start um. HA: neue Option `guest_gateway`, `gast_pforte` bleibt im Schema (`bool?`), weil Home Assistant gespeicherte Optionen bei einer Schemaänderung verwirft; beide schalten ein. Windows: Schlüsselkopie `gateway-key.json` (zusätzlich die alte). Tests mit Gegenprobe: `gateway-old-names-test`, `gateway-key-names`, `install-gateway` (Block E1b), `docker-entrypoint`, `windows-gateway`. Nicht umgestellt: siehe `docs/refactor.md`.
- **R32 E1c-a.** Shell-Skripte, PowerShell-Skripte, Inno-Setup-Code, `tools/` und `tests/` haben englische Bezeichner (`tools` 8 → 0, `tests` 91 → 34; der Rest steckt in den Tests des Abgleichs Pforte ↔ App). Shell: `PFORTE_*` heißt `GATEWAY_*`, `legacy_name_note` statt `alte_namen_merken`, `healthy`, `roll_back`, `restore_previous` und weitere Funktionen; `YES`, `PACKAGE`, `--dry-run` mit den alten Namen als Übergang (`install.sh`, `proxmox-install.sh`, `gateway-https.sh`; Hinweis und Zeile in `legacy-names.tsv`). PowerShell: Parameter englisch, die alten als `[Alias()]`; `Write-LegacyNotes` meldet sie. `layerholm-dienst.exe` und die Aufgabe `pforte` im Setup bleiben (Update und Rückweg ließen sich ohne echtes Windows nicht prüfen). Werkzeuge: `tools/legacy-flags.mjs` bildet die alten Schalter (`--stand-senken`, `--ohne-tests`, `--nur`, `--liste` …) und Variablen (`BILDER_ZIEL`, `LAYERHOLM_OHNE_TS`, `LAYERHOLM_TEST_OHNE_SCHRIFTEN`) auf `--lower-state`, `--no-tests`, `--only`, `--list` …, `IMAGES_OUT`, `LAYERHOLM_NO_TS`, `LAYERHOLM_TEST_NO_FONTS` ab; `package-contents.mjs` kennt `list`, `copy`, `legal` (alt `liste`, `kopieren`, `recht`). Bilder in `booklets/images/` und die Issue-Vorlagen (`bug.yml`, `wish.yml`, `printer-diagnosis.yml`) haben englische Dateinamen; ältere Fassungen der App verweisen noch auf `fehler.yml` und Co., GitHub zeigt dort das leere Formular. Das Zählwerk `tools/german-names.mjs` zählt Muster in regulären Ausdrücken nicht mehr als Deklaration. Tests: `e1ca-shell-names`, `windows-ps-names`, `tool-flags`, `e1ca-files`, erweiterte `windows-rollback` und `check-chain`, jeweils mit Gegenprobe.
- **Neuer Link.** `POST /api/gateway/guests/<id>/link` ({ link_tage? }), nur Admin, nur Zustand `eingeladen`, 409 sonst, 429 über 3 je Gast und Stunde oder 20 insgesamt (`createReportThrottle`). Pforte: `konto_anlegen_einladung` mit `ersetzen: true` setzt ältere ungenutzte Einladungen derselben `ext_id` auf `aktiv = 0`, 409 bei vorhandenem Konto, 400 bei nicht-booleschem Wert. Logik in `lib/gateway/gateway-guest-renew.js`.
- **Projekt fertig.** `projectFinish` (`lib/guests/wish-state.js`) am Übergang nach `gedruckt` in `sync()`, `wishSave`, `commit` der Teile-Liste und `zuProject`. `GET /api/wishes` liefert an `stand` das Feld `reprint_open`, solange ein Nachdruck offen ist und das Projekt nicht mehr vor „Fertig“ steht.
- **Projekt zurück (F1).** `projectFinish` merkt die vorige Stufe in `projects.stage_before_finish` (neue Spalte, `addCol` in `lib/db/schema.js`, ohne Stufe: `request`). `projectReopen` (`lib/guests/wish-state.js`) setzt sie zurück und leert die Marke, aber nur bei Stufe `finished`, Marke gesetzt, ohne `invoice_no`, ohne Zeile in `invoices`, `paid` 0, `handover` leer, `closed` 0. Aufrufer: `wishSave` (`status: 'accepted'` bei Stand `printed`, App und API), `wishPlan`, `commit` der Teile-Liste (nur ohne offene Nachdruck-Zeile). Jede Änderung von `projects.stage` über das generische Speichern (`prepareUpdate` in `lib/db/tables-rules.js`) leert die Marke, ebenso `projectHandOver`; so erkennt die App die Handänderung, auch wenn jemand die Stufe zurück auf „Fertig“ stellt. Ein Weg von der Pforte gibt es nicht (`stateFromGateway` ist ungenutzt, `fieldsUpdate` setzt nur `changed`). Hängt an der Funktion „wuensche“, einen eigenen Schalter gibt es nicht. Folgt das Projekt auf `finished` dem Wunsch weiter, gilt `projectsSync`: ein auf „angenommen“ zurückgesetzter Wunsch springt dann beim nächsten Lesen wieder auf „gedruckt“. Tests: `tests/unit/feat3.test.mjs`, `tests/feat3-gateway-test.mjs`.
- **Frage nach dem Annehmen.** `wish_messages.art` / `nachrichten.art` kennen `frage`. Der Sync-Weg wiederholt eine abgelehnte Nachricht ohne `art` (ältere Pforte). Die Pforte liefert `antwort_erwartet` in Liste und Detail, die Gast-Seite zeigt es.
- **Tests.** `tests/unit/feat3.test.mjs`, `tests/feat3-gateway-test.mjs` (echte Pforte), `tests/feat3-edge-test.mjs` (Edge, 375 und 1280 px, hell und dunkel).
- **P0b: Werkzeuge für die restlichen deutschen Feldnamen.** `tools/german-props.mjs` zählt deutsche Eigenschafts- und Feldnamen in drei Bereichen (Produktion, Browser, Tests); der Stand in `tools/german-props-state.json` darf nur sinken, der Zähler läuft im Schritt „namen“ von `check.mjs`. `tools/rename-field.mjs <alt> <neu> --files …` benennt einen Bezeichner wortgenau nur im Code um (auch in `${…}`) und meldet Zeichenketten, SQL-Texte, Template-Text, Kommentare und Dateien außerhalb der Liste, statt sie zu ändern; `--dry-run` zeigt nur. `tools/js-segments.mjs` trennt Quelltext in Code, Kommentar, Zeichenkette, Template-Text und Regex. Die Wortliste `tools/german-words.json` kennt rund 250 Wörter mehr; was den Zähler deutscher Bezeichner heben würde, steht vorerst unter `props_only` (`german-names.mjs --extended` nennt diese Bezeichner). Tests `german-props`, `rename-field`, `js-segments` mit Falle und Gegenprobe.

## 15.12.2026: Neue Namen im Hintergrund, bei Docker eine Zeile prüfen

Fast alles bleibt, wie du es kennst. Nur wer Docker nutzt, prüft nach dem Start eine Zeile. Der erste Punkt sagt, welche.

### Das musst du tun
- **Nur bei Docker mit altem Ordner `daten`: prüfe die Zeile `./daten:/data` in deiner `docker-compose.yml`.** Neue Installationen nutzen `./data`. Hast du schon `./daten`, benenne nichts um. Siehst du nach dem Update die Einrichtungsseite mit einem Hinweis statt deiner Daten, trage die Zeile `./daten:/data` ein und starte neu. Deine Daten liegen unberührt in `./daten`.
- **Alle anderen:** nichts. Auf einer ganz neuen Installation brauchst du beim ersten Öffnen den Einrichtungscode (siehe unten).

### Das ändert sich für dich
- **Neue Installation: Einrichtungscode.** Bevor es ein Konto gibt, fragt Layerholm einen Code ab, den nur du lesen kannst. So legt kein anderes Gerät im Heimnetz das erste Konto an oder spielt Sicherungen ein. Du findest ihn am Ende der Installation, auf der letzten Seite des Windows-Setups, bei Docker mit `docker logs` und im Add-on im Reiter *Protokoll*. Bestehende Installationen merken nichts.
- **Die Seite lädt nach dem Update einmal neu.** Das dauert Sekunden. Offline gewartete Aufgaben gehen durch.
- **Beim ersten Start räumt Layerholm selbst auf.** Es benennt Ordner und Einstellungen im Datenordner um. Du richtest nichts neu ein. Vorher legt es eine Kopie der Datenbank an, `vorher-update-…`, verschlüsselt, wenn deine Sicherungen verschlüsselt sind. Klappt die Kopie nicht (zum Beispiel weil die Platte voll ist), startet Layerholm nicht und ändert nichts. Layerholm löscht die Kopie nach 90 Tagen selbst. Früher geht es unter *Daten aufräumen*.
- **Alte Adressen und Namen laufen weiter.** Skripte, Kurzbefehle, Home Assistant, gedruckte Etiketten, deine Einstellungsdatei und gespeicherte Startseiten funktionieren wie vorher. Im Protokoll stehen dazu höchstens 50 Zeilen pro Stunde. Willst du die Namen angleichen, hilft die Tabelle der alten Namen in `INSTALLATION.md`.
- **Neue Sicherungen haben neue Namen.** Sie heißen `layerholm-media-…`, `layerholm-complete-…` und `layerholm-migration-…`. Alte Sicherungen spielst du weiter zurück.
- **Gäste und Wünsche.** „Gast-Pforte einschalten“ schaltet die Druckwünsche jetzt mit ein. Vorher sah ein Gast „Eingegangen“, und du sahst den Wunsch nicht. „Abgeholt“ am Wunsch schließt das Projekt, die Anzahl aus dem Wunsch („× 2“) steht im Projekt. Die Gäste-Seite zeigt, ob die Pforte Dateien annimmt. Das fragt die App selbst ab, die Pforte schickt ihr nichts.
- **Teile-Liste für Wünsche mit mehreren Teilen.** Du teilst einen Wunsch in Zeilen auf, zum Beispiel 2× PLA weiß und 2× PETG rot, ergänzt einen Nachdruck und hakst jede Zeile einzeln als gedruckt ab. Das geht über den Knopf „Teile ändern“, bis der Gast abholt. Der Gast liest die Liste und jede Änderung auf seiner Wunschseite. Fügst du nach „Gedruckt“ eine offene Zeile hinzu, steht der Wunsch wieder auf „Angenommen“.
- **Material und Farbe eines angenommenen Wunschs ändern.** Druckst du mit einer anderen Farbe, ändert der Knopf „Material/Farbe ändern“ den Wunsch. Der Gast liest auf seiner Wunschseite, was vorher stand und was jetzt gilt, mit Datum und deiner Notiz (freiwillig). Ein Projekt aus dem Wunsch zieht mit, solange dort noch nichts gedruckt ist.
- **Ablehnen fragt nach.** Lehnst du den Wunsch eines Gasts ab, fragt Layerholm erst nach. Du kannst dem Gast einen Grund schreiben (freiwillig), und er liest ihn auf seiner Wunschseite. Die leere Karte am Ende der Wunschseite eines abgelehnten Wunschs ist weg.
- **Gast-Seite sieht aus wie die App.** Der Kopf ist blaugrün mit orangem Band. Die Startseite fragt „Was darf es sein?“ und fasst den Datenschutz in drei Sätzen zusammen.
- **Zurück zur vorigen Fassung.** `install.sh --zurueck --ja` spielt den Stand von vor dem Update zurück: Datenbank, Ordnernamen und die Namen in deinen Einstellungsdateien. Das Skript nennt dir vorher den Zeitpunkt. Was du seit dem Update eingetragen hast, ist danach weg. Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten, und Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen. Die Kopien `vorher-update-…` und `vorher-rueckweg-…` löscht die vorige Fassung nicht nach 90 Tagen; lösche sie dann von Hand (Befehl in `INSTALLATION.md`). Gäste, die du seit dem Update gelöscht hast, bleiben gelöscht. Anmeldungen, API-Schlüssel und Passwörter sind wieder so wie vor dem Update. Unter Windows macht das der Startmenü-Eintrag „Layerholm – Vorige Fassung wiederherstellen“. Spiele Sicherungen der neuen Fassung nicht in der alten Fassung ein: Sie meldet Erfolg und lässt Daten weg. Docker und Home Assistant: siehe `INSTALLATION.md`.
- **Keine feste KI-Adresse mehr.** Ältere Fassungen hatten die Adresse `http://192.168.1.10:11434` für eine lokale KI fest eingetragen. Layerholm entfernt sie einmal beim ersten Start. Eine Adresse, die du selbst einträgst, bleibt, auch diese.
- **Kleinere Verbesserungen.** Vertippt sich ein Gast bei der Adresse, sieht er „Diese Seite gibt es nicht“. Das Mailserver-Feld ist am Handy nicht mehr abgeschnitten. Die Anmeldung hält die App nicht mehr kurz an. Der Chip-Leser folgt den Schaltern für NFC und Waage. Das Handbuch-PDF belastet den Server weniger.
- **Fotos der Gäste (neue Funktion, ab Werk aus).** Gäste hängen Fotos an einen Wunsch und an Nachrichten. Die Gast-Pforte entfernt Standort und Kameradaten, prüft jedes Foto mit der Virenprüfung und nimmt ohne erreichbaren Scanner keine an. Du schaltest es unter *Einstellungen › Funktionen* ein (*Gast-Pforte: Fotos der Gäste*).
- **Kleine Korrekturen an Gäste-Seite und Status.** Der Hinweis „Datenschutz-Kontakt fehlt“ öffnet jetzt das Feld. *Mehr › Status* zeigt eine Zeile zur Gast-Pforte: an oder aus, verbunden, letzter Abgleich. „Was ist neu?“ hält den Technikteil jeder Fassung eingeklappt. Ein neuer Wunsch mit Nachricht trägt nicht mehr zweimal die Marke „Neu“. Die Felder für Tag und Uhrzeit der Abholung haben Beschriftungen. Der Hinweis zu Fotos erscheint beim Gast nur dort, wo er stimmt. Links der Pforte lassen sich auf dem Handy leichter treffen.
- **Restliche Korrekturen aus der Prüfung.** Ein Projekt, dessen Wunsch schon abgeholt ist, schließt sich jetzt von selbst, sobald die Rechnung bezahlt ist. Eine mit einem Wunsch verknüpfte Datei zeigt vor dem ersten Druck nicht mehr „2 von 3“. Die Lager-CSV schreibt das Restgewicht mit Komma. Das Setup bietet „im Browser öffnen“ nur an, wenn die App antwortet, und der Rückweg nennt den Zeitpunkt der Kopie in deiner Ortszeit und warnt nur einmal. Die Gäste-Seite und der Status erklären Fachwörter einfacher, und die Datenschutz-Kurzfassung nennt Aufbewahrung und Kopien. Die Anmeldung zeigt unter Name und Passwort kurze Hinweise.

### Für Entwickler
- **Netzwerkprofil-Abfrage hängt nicht mehr (`lib/backup/windows-network.js`).** `runLimited` ersetzt `execFile`: eigener Zeitwächter, bei Ablauf beendet `taskkill /T /F` den ganzen Prozessbaum, stdin zu, Ausgabe begrenzt, Kind und Pipe per `unref`, keine zweite Abfrage, solange der alte Prozess lebt. Die Umgebungsvariable `LAYERHOLM_NO_NETWORK_PROFILE=1` schaltet die Abfrage ab; `tests/helpers.mjs` und `tests/all.mjs` setzen sie für Testserver. Test mit hängendem Befehl samt Enkelprozess in `tests/unit/windows-network.test.mjs`.
- **Restliche Befunde Prüflauf 12 (Durchlauf 3).** `closeProject` in `lib/billing/invoice-payments.js` schließt übergebene Projekte bei Zahlung, `printFileLink` hebt `planned_prints.qty` auf die Stückzahl des Wunschs, `names-rollback.js` kennt `--no-warning` und `localTimeText`, das Anmeldeprotokoll der Pforte zählt erfolgreiche und fehlgeschlagene Ereignisse getrennt (je 60 pro Minute), `ip_tage` zeigt höchstens 7 Tage, `tools/german-names.mjs` zählt auch `pforte/public` (Stand `gateway_browser`). Tote Funktionen entfernt, `docs/code-rules.md` um Dateigröße und Beträge ergänzt, `remain_len` des Creality-Adapters ist die Restlänge in Metern (nirgends angezeigt).
- **Fotos der Gäste.** Funktion `gastpforte_bilder` (App) meldet per `funktionen_setzen` das Feld `bilder` an die Pforte (Einstellung `funktion_bilder`). Gateway: `lib/image-clean.js` schreibt JPEG, PNG und WebP ohne Metadaten neu (nur die JPEG-Ausrichtung bleibt als 34-Byte-EXIF), `lib/images.js` und `lib/image-api.js` (`POST/GET/DELETE /api/images`, Tabelle `guest_images` als BLOB mit Kaskade, `images` in Wunsch und Nachricht, `/sync/bilder/<id>`), Scan über `GATEWAY_CLAMD` (auch Buffer), Schalter `GATEWAY_IMAGE_SCAN`, `GATEWAY_IMAGE_MAX_MB`, `GATEWAY_IMAGES_PER_WISH`. App: `lib/gateway/gateway-images.js` holt vorgemerkte Fotos, `lib/guests/wish-images.js` (Tabelle `wish_images`, `wish_messages.pforte_id`) prüft und liefert `GET /api/wishes/:id/image?n=`; Auskunft und Löschen über `historyDelete` und `guest-info.js`.
- **Teile-Liste.** Tabelle `wish_parts` (Zeilen je Wunsch, `planned_prints.wish_part_id` verknüpft den Merkposten, ein Trigger räumt beim Löschen auf), Datenschicht `lib/guests/wish-parts.js`, Warteschlange `wish-parts-queue.js`, Route `POST /api/wishes/:id/parts` (`/material` bleibt als Alias). Sync-Feld `parts` nur bei mehr als einer Zeile oder abweichender Zeile, sonst byte-gleich wie bisher; die Pforte speichert es in `wuensche.parts`. Auskunft nennt `teile`.
- **Windows-Setup wartet auf den Einrichtungscode.** Die App legt `setup-code.txt` erst einige Sekunden nach dem Dienststart an. `layerholm.iss` wartet jetzt in `CurStepChanged(ssDone)` bis zu 20 s (Update: 4 s, still: gar nicht) und zeigt auf der letzten Seite den Code oder, wenn er fehlt, den Pfad der Datei (`C:\ProgramData\Layerholm\setup-code.txt`). Der Browser-Assistent nennt für Windows ebenfalls den ganzen Pfad. Nicht an echtem Windows geprüft. Nach der Selbstrückroll bleibt `/opt/layerholm.service.alt` nicht mehr liegen.
- **Einrichtungscode.** `lib/auth/setup-code.js` legt `setup-code.txt` im Datenordner an (Modus 0600, Windows per `icacls` nur SYSTEM, Administratoren und das Konto des Prozesses; schlägt das fehl, bleibt die Einrichtung gesperrt). Format 3×4 Zeichen ohne 0, O, 1, I, L. Die Wege `POST /api/auth/setup`, `POST /api/auth/setup-code` (Prüfung), `migration/nas/list`, `migration/nas/restore`, `migration/import` und `migration/ha-copy` verlangen die Kopfzeile `X-Setup-Code`, ohne Ausnahme für localhost; Vergleich in fester Zeit, 403 ohne oder mit falschem Code, nach 8 falschen Codes in 10 Minuten 429. Ein fehlender Code zählt nicht als Fehlversuch. `GET /api/auth/state` meldet `setup_code`. `LAYERHOLM_SETUP_CODE=0` schaltet es ab (die Testläufer in `tests/helpers.mjs` setzen das; `tests/setup-code-test.mjs` schaltet ein).
- **Rückrollen mit Gast-Pforte.** Geht ein Update zurück, bekommt die Pforte ihre alte Dienstdatei (`PFORTE_DATA_DIR`) und wird gestartet, wenn sie vor dem Update eingeschaltet war. Der Zustand wird vor dem Zurückstellen der Namen gemerkt.
- **Rückweg und Belege.** Eine übernommene Rechnung, deren Projekt oder Kunde im zurückgespielten Stand fehlt, verliert nur die Verknüpfung (`project_id`/`customer_id` leer). Daten und Nummer bleiben; ein neues Projekt mit derselben Nummer wird nicht mehr als „hat schon eine Rechnung“ abgelehnt.
- **KI-Einstellungen per Schnittstelle.** `PUT /api/ai/settings` (und `/api/ki/settings`) nimmt die alten Namen `ki_…` an und speichert sie unter `ai_…`. Einen unbekannten Namen weist die Schnittstelle mit 400 ab, statt 200 zu melden und nichts zu speichern.
- **API-Pfade umbenannt.** `/api/rechnung/…` heißt jetzt `/api/invoices/…`, `/api/verkauf/…` heißt `/api/sales/…`, `/api/pforte/…` heißt `/api/gateway/…`. Die alten Pfade gelten weiter. Layerholm schreibt sie vor jeder Prüfung um, also gelten Anmeldung, Rolle, Schutz vor fremden Seiten und abgeschaltete Funktionen gleich. Eine Weiterleitung gibt es nicht.
- **Dateinamen im Browser-Code englisch.** Aus `public/rechnung.js` wird `public/invoice.js`, aus `public/grundlagen.js` wird `public/basics.js`. Die Vorlagen für den Datenimport liegen unter `/templates/`, die erzeugten Skripte heißen `/gen/features.js` und `/gen/rules.js`. Der Offline-Speicher heißt `lh-offline-v2`, der alte wird beim ersten Öffnen gelöscht.
- **Datenordner und Datenbank.** Zum Beispiel heißt `kaufbelege` jetzt `purchase-receipts`, `bibliothek` `library`, `druckdateien` `printfiles`. Einstellungen, Tabellen und Spalten sind umbenannt. Der Umzug läuft in einem Schritt. Bricht der Start ab, beginnt er beim nächsten Mal von vorn.
- **Umgebungsvariablen.** `PFORTE_AKTIV` heißt `GATEWAY_ENABLED`, und so weiter. Je alter Variable steht eine Zeile im Protokoll. `install.sh` ersetzt die alten Namen in `/etc/default/layerholm` und `pforte.env` durch die neuen. Der Wert bleibt, daneben liegt die Kopie `<Datei>.vor-umbenennung`.
- **Programmordner englisch.** `gemeinsam` heißt jetzt `shared`, `ki` heißt `ai`. `install.sh` räumt die alten Ordner beim Update weg und holt sie beim Rückweg (`--zurueck`, Rückrollen nach einem Fehlstart) zurück; das Windows-Setup tauscht den ganzen Ordner `app` und braucht keine Sonderregel.
- **Material und Farbe ändern.** `POST /api/wishes/<id>/material` ({ material, color, color_hex?, note? }, Note höchstens 500 Zeichen) gilt nur im Stand `angenommen`. Die Antwort nennt in `projekt_material`, was im Projekt geschah (`aktualisiert`, `schon_gedruckt` oder null). Die Änderung steht als Eintrag mit `wish_messages.art = 'aenderung'` im Verlauf und geht über den bestehenden Weg als Nachricht an `/sync/stand`; `art` kommt nur bei einer Änderung mit. Die Pforte speichert es in `nachrichten.art` (Spalte ohne neue Schema-Stufe) und zeigt dem Gast `art` und `tag`. Eine ältere Pforte lehnt die Nachricht ab, der Gast sieht dann nur das neue Material und die neue Farbe.
- **Grund beim Ablehnen.** `PUT /api/wishes/<id>` nimmt zu `status: "abgelehnt"` das Feld `reason` (höchstens 500 Zeichen) und speichert es in `wishes.reject_reason`; jeder andere Stand löscht es. Die App sendet es als `reject_reason` mit dem Stand an `/sync/stand`. Die Pforte hält es in der Spalte `wuensche.reject_reason` (ohne neue Schema-Stufe) und zeigt es dem Gast nur im Stand `abgelehnt`.
- **Adressen mit `#`** (`#einstellungen`, `#gaeste`) bleiben.
- **Umzug der Datenbank verwirft nie still.** Stehen alte und neue Tabelle nebeneinander, löscht er nur eine leere oder eine in der neuen enthaltene. Sonst liegt die alte als `…_aside_<Datum>` beiseite, Protokoll und *Mehr › Status* melden sie (`node lib/db/names-rollback.js --aside-loeschen` räumt sie weg). Bei Einstellungen gewinnt der neue Wert. Der Papierkorb holt Einträge von vor dem Umzug mit den neuen Namen zurück.
- **Zähler für alte Namen.** `GET /api/status` liefert das Feld `legacy_use` mit den alten API-Pfaden (`api_paths`) und den alten Umgebungsvariablen (`env`), die seit dem Start benutzt wurden: Name, neuer Name, Anzahl, erster und letzter Zeitpunkt. Die Zähler zählen nur und schalten nichts ab. Sie laufen im Speicher und beginnen mit jedem Neustart bei null.
- **Protokoll.** Zeilen, die Fremde mit jeder Anfrage auslösen können (fremder Host-Name in der App, gesperrte Anmeldung und Einladung in der Pforte), erscheinen höchstens einmal pro Minute und Art, mit der Zahl der übergangenen Zeilen.
- **Hinweis für Skripte, die die API lesen.** Die API zeigt Spalten unter ihrem neuen Namen. `GET /api/wishes` liefert `guest_reply_at`, `model_from_wish` und `workshop_read_until` statt `gast_antwort_at`, `modell_aus_wunsch` und `werkstatt_gelesen_bis`. Der Datenexport `/api/comfort/all.zip` hat neue CSV-Dateinamen (zum Beispiel `gateway_guests.csv`, `invoice_numbers_issued.csv`) und neue Spaltenköpfe. `PUT /api/settings` nimmt nur noch die neuen Einstellungsschlüssel. Ein alter Schlüssel gibt 400, die Meldung nennt den neuen Namen.
- **Verbindungen räumen sich auf.** App und Gast-Pforte schließen eine Verbindung, wenn sie früh geantwortet haben (zum Beispiel mit 401 oder 403) und der Körper der Anfrage noch nicht gelesen ist. Sie trennen auch einen Client, der eine Antwort 120 Sekunden lang nicht abholt. Je Adresse sind höchstens 200 Verbindungen an der App und 60 an der Pforte offen. Der eigene Rechner und die eingetragenen Proxys sind davon ausgenommen. Steht ein Proxy nicht in der Liste, teilen sich alle Geräte hinter ihm diese Grenze.
- **Abgebrochene Downloads geben ihre Datei frei.** Modelle, Vorschaubilder, Kaufbelege, Warteschlange und Wunsch-Dateien laufen über denselben Weg wie die Sicherungen; bricht der Abruf mitten ab, schließt Layerholm die Datei.
- **Alte API-Pfade zählen nur nach der Anmeldung.** Anonyme Anfragen füllen den Zähler `legacy_use` nicht mehr.
- **Vor der Einrichtung nur noch das Nötigste.** Die NAS- und Sicherungswege der Einrichtung (`/api/migration/nas/…`) gehen ohne Konto nur aus dem eigenen Netz und höchstens 20-mal je Minute.
- **`HEAD` auf die Gast-Seiten** (`/gast`, `/e/<Code>`) antwortet wie `GET`, nur ohne Inhalt.
- **Leere Verbindungen schließen sich.** App und Gast-Pforte trennen eine Verbindung, über die nach 30 Sekunden (Pforte: 15) noch nichts angekommen ist. Uploads, Downloads und der Kamera-Stream laufen weiter wie bisher.
- **Alte Tabellen vom Umzug verfallen nach 90 Tagen.** Tabellen `…_aside_<Datum>`, die der Umzug beiseitelegt, löscht Layerholm nach 90 Tagen selbst, wie die Kopien `vorher-update-…` und `vorher-rueckweg-…`. Bis dahin zeigt *Mehr › Status* sie an.
- **`install.sh --entfernen` räumt auch `/etc/default/layerholm.vor-rueckweg` weg.** Die Kopie enthält das Samba-Passwort.
- **Rückweg bei Docker und in den Heften.** `INSTALLATION.md` beschreibt jetzt die Schritte für Docker: Container anhalten, den Datenstand von vor dem Update zurückspielen, den Ordner `gateway` wieder `pforte` nennen, dann das Abbild zurücksetzen. Die Hefte nennen für Linux und Windows den Weg über `install.sh --zurueck --ja` und den Startmenü-Eintrag „Layerholm – Vorige Fassung wiederherstellen“. Das Zurückspielen von Hand mit der alten Fassung führt auf der neuen Datenbank zu fehlenden Daten.
- **Speicherdauer der Kopien jetzt richtig im Datenschutztext.** Kopien vor einem Update und vor einem Rückweg löscht Layerholm nach 90 Tagen, die letzten drei Stände „vorher“ bleiben ohne Zeitgrenze. Der Datenschutztext der Pforte, das Verarbeitungsverzeichnis und die Auskunft sagen das jetzt. Die Auskunft rechnet die Monate der Sicherungen aus deinen Einstellungen, statt immer „13 Monate“ zu nennen.
- **Lizenzen für das Docker-Abbild.** `LIZENZEN.md` sagt jetzt, dass das fertige Abbild Pakete von Alpine Linux mitliefert, und nennt, was vor dem ersten Release zu erledigen ist. Veröffentlicht ist noch nichts.
- **Windows-Rückweg im Setup.** Startet ein Update nicht, spielt das Setup selbst den Datenstand zurück, bevor es die Fassungen tauscht. Fehlt das Passwort einer verschlüsselten Kopie, tauscht es nichts (stilles Setup: `LAYERHOLM_BACKUP_PASSWORD`, Rückgabe 13).
- **Stilles Windows-Setup hängt nicht mehr ohne Passwort.** `names-rollback.js` fragt nur noch, wenn niemand `--no-prompt` (oder `LAYERHOLM_NO_PROMPT=1`) setzt; `isTTY` ist in der versteckten Setup-Konsole auch wahr. `zurueck-windows.ps1 -Auto -KeineFrage` reicht den Schalter weiter, das Setup übergibt ihn bei `/SILENT`/`/VERYSILENT`, `install.sh` ohne Terminal ebenso. Ohne Passwort endet der Rückweg sofort mit 5 (Setup: 13). Die Passwortfrage selbst gibt nach 120 s auf (`LAYERHOLM_PROMPT_TIMEOUT_S`). Test: `tests/unit/rollback-no-prompt.test.mjs`.
- **Fehlerfälle von `install.sh` und Start (Prüflauf 12, Durchlauf 3).** Scheitert die Vorprobe der neuen Fassung, bleiben Dienst und Ordnernamen unberührt: Die Datenordner werden erst nach der Vorprobe und dem Austausch umbenannt. Das Rückrollen nach einem Fehlstart stellt Einstellungsdateien, `PRINTFILES_DIR` und den Samba-Pfad wie `--zurueck` auf die alten Namen zurück. Ohne Passwort nennt die Meldung den Befehl `LAYERHOLM_BACKUP_PASSWORD=… bash layerholm/install.sh --zurueck --ja`. Scheitert die Sicherung vor dem Umstieg, benennt `server.js` die Datenordner wieder zurück, und `names-rollback.js` tut es auch, wenn die Datenbank noch die alten Namen trägt.

## 14.12.2026: Fertiges Docker-Abbild

- **Docker: fertiges Abbild.** Wer Docker nutzt, holt Layerholm künftig fertig, statt es selbst zu bauen. Solange das Paket privat ist, ist dafür eine Anmeldung nötig. Die Schritte stehen unten bei „Für Entwickler“ und in `INSTALLATION.md`.
- **Update und Zurückrollen** im Abschnitt „Zurück zur vorigen Fassung – Docker“ der Anleitung nennen jetzt den neuen Abbildnamen.
- **Nicht geprüft:** Der Workflow lief noch nie auf GitHub, und das Abbild wurde nie gezogen. Der Test prüft nur den Text der Workflow-Datei.

### Für Entwickler
- **Abbild ziehen statt bauen.** Bei jedem Release baut GitHub das Abbild `ghcr.io/layerholm/layerholm` für Intel/AMD und ARM 64 Bit. `docker compose pull` holt es, `docker compose up -d` startet es. Selbst bauen geht weiter mit `docker compose up -d --build`.
- **Anmeldung nötig, solange das Paket privat ist.** Das Repository ist privat, darum auch das Paket. Du meldest dich mit `docker login ghcr.io` an und nimmst ein Token mit dem Recht `read:packages`. Ohne Anmeldung geht es erst, wenn der Inhaber das Paket öffentlich stellt.

## 14.12.2026: Umstieg vom früheren Namen entfernt, Entfernen und Hinweise für den Betrieb

- **Der Umstieg von der früheren Fassung ist raus.** Wer noch eine ganz alte Installation hat, spielt sie über eine App-Sicherung oder ein Umzugspaket in eine frische Installation zurück. Alte Sicherungen bleiben lesbar.
- **`install.sh --entfernen`** nimmt Layerholm wieder vom Rechner: beide Dienste (`layerholm`, `layerholm-pforte`) anhalten und abschalten, Dienstdateien und Programmordner löschen, den Abschnitt `[druckdateien]` samt Benutzer `druck` aus Samba nehmen, den Caddyfile nur dann zurücksetzen, wenn er von Layerholm stammt. Mit `--daten-behalten` bleiben Daten und Einstellungen liegen. Am Ende steht, was übrig bleibt, samt Befehl für `apt-get purge`. Ohne `--ja` fragt das Skript vor dem Löschen nach.
- **Samba nur, wenn Port 445 frei ist.** Lauscht dort schon ein SMB-Server, richtet install.sh keine zweite Freigabe ein, nennt `NO_SAMBA=1` und den Bind-Mount und macht sonst weiter. `SMB_TROTZDEM=1` erzwingt die Freigabe. Die Einstellungsdatei bekommt höchstens 0640.
- **Mehr › Status warnt** bei zu offenen Rechten der Dateien mit Geheimnissen (Einstellungsdatei, Datenbank, Schlüssel der Pforte) und wenn die Liste der Druckerfehler-Texte älter ist als 30 Tage. Beides blockiert nichts.
- **Doku:** Tabellen „Was install.sh auf dem Rechner ändert“ und „Was liegt wo, mit welchen Rechten, wer liest mit“ in `SECURITY.md`, die erste auch in `layerholm/ANLEITUNG.md`, dazu die Abschnitte „Wer hält die Pakete aktuell“ und „Layerholm entfernen“.
- **Geprüft:** Einheitstests, die ganze Prüfkette, `install.sh` mit Bash-Attrappen (kein echtes systemd, apt oder Samba). **Nicht geprüft:** ein echter Lauf von `--entfernen` und der Samba-Prüfung auf einem frischen Debian, die Rechte-Warnung auf Linux in der laufenden App (der Test dazu läuft nur dort), die neu gebauten PDF-Handbücher.

### Für Entwickler
- **Der Umstieg von der früheren Fassung ist raus.** Die App benennt keine Datenbank, keine Ordner, keine Dienste und keine Einstellungen mehr um. Neu sind alle Namen `layerholm`. Wer noch eine ganz alte Installation hat, spielt sie über eine App-Sicherung oder ein Umzugspaket in eine frische Installation zurück. **Das fällt weg:** die alten Umgebungsvariablen mit dem früheren Vorsatz, die alten Webhook-Kopfzeilen, das Umbenennen von Entitäten in Home Assistant und das Erkennen alter Sicherungs- und Paketnamen (Nachtsicherungen mit `druckwerk` oder `filamentlager` im Namen erkennt die App weiter).
- **Alte Sicherungen bleiben lesbar.** Einige feste Kennungen im Verschlüsselungsformat tragen noch den früheren Namen als Bytes. Sie stehen jetzt in `lib/format-kennungen.js`, sind nicht mehr als Klartext lesbar und ändern sich nie, sonst wären vorhandene Sicherungen, Medienpakete, Umzugspakete, HA-Kopien und Pforte-Schlüssel unlesbar. Ein Test spielt Pakete aus dem alten Stand zurück; ein zweiter ändert je Kennung ein Byte und prüft, dass das Entschlüsseln dann scheitert.

## 14.12.2026: Kopfzeile auf dem Handy, Druckarchiv-Download, Medienpakete

- **Titel und Zähler überlagern sich nicht mehr.** Auf dem Handy (375 px) stand der Seitentitel über dem Zähler („AMS“ über „14 von 15 Slots belegt“, „Wunschzettel“ über „18 Posten“). Der Zähler steht jetzt in einer eigenen Zeile unter Titel und Knöpfen, ein zu langer Titel bricht in seiner Box um. Ab 560 px bleibt alles in einer Zeile.
- **Druckarchiv: Herunterladen.** Jede Archivkarte hat den Knopf „Herunterladen“. Er lädt die archivierte Datei direkt im Browser. Der Server bestimmt die Datei allein über die Druck-ID aus der Datenbank; ein Pfad aus der Anfrage gilt nie. Bei einer reinen Vorschau-Kopie bleibt der Hinweis „nicht druckbar“. Gäste und nicht angemeldete Besucher bekommen nichts.
- **Medienpaket erkennt der Server.** Ob eine Sicherung ein Medienpaket ist, meldet die Liste (Feld `medien`). Die Oberfläche rät nicht mehr aus dem Dateinamen und kennt den früheren App-Namen nicht.
- **Geprüft:** Einheitstests, Browser-Messung bei 375 und 1280 px in Edge (alle Seiten), Server-Test mit Rechten, Pfad-Tricks und fehlender Datei. **Nicht geprüft:** echte Handys, andere Browser als Edge.

## 14.12.2026: AMS-Menü: Rolle mit der Waage wiegen

- **Neu: „Mit Waage wiegen“** im AMS-Menü einer Rolle, neben „Restgewicht anpassen“. Es erscheint nur mit eingeschalteter Waage-Funktion und mindestens einer Waage. Du legst die Rolle auf, die App wartet auf ein stabiles Gewicht (höchstens 2 Minuten), zieht die Leerspule ab und zeigt den Rest. Gespeichert wird erst nach deiner Bestätigung, auch mit „Rest sofort übernehmen“.
- **Deckel zählt.** Gehört ein aufgelegter Deckel mit Chip zu einer anderen Rolle, bucht die App auf diese und sagt es vor dem Bestätigen.
- **Abschaltbar** unter *Einstellungen › Waage* (Haken „Rest mit Waage wiegen“, ab Werk an). Normales Wiegen und die Marken „bitte wiegen“ bleiben unverändert.
- **An echter Waage ungeprüft.** Getestet nur mit einer Attrappe. Mehrere Waagen erkennt die App am Namen in der Messung (`scale`); die Firmware sendet ihn noch nicht.

## 10.12.2026: Der frühere Name steht nur noch im Umstiegscode

Aufräumen im Hintergrund. Gespeicherte Profile, Sicherungen und Daten bleiben, wie sie waren.

- **Profil-Felder heißen neu.** Importierte Slicer-Profile tragen jetzt `layerholm_quelle` und `layerholm_extra`. Die App schreibt nur noch diese Namen. Beim Lesen gelten die beiden früheren Felder weiter, sodass gespeicherte Profile und alte Exporte unverändert erscheinen. Ein Test prüft beide Wege.
- **Waage: englische Namen in der Firmware.** Die Datei heißt jetzt `layerholm-scale.yaml`, der Gerätename `layerholm-scale`, die Secrets heißen `wifi_ssid`, `wifi_password`, `fallback_ap_password`, `ota_password`, `app_url` und `scale_key`. Die Meldungen an die App haben schon englische Felder und bleiben gleich. Firmware 2.7. An der echten Waage geprüft: Wiegen und Buchung in der App.
- **Passwort-Regel.** Der frühere Name steht nicht mehr auf der Liste der Wörter, die ein Kennwort nicht enthalten darf. Es bleibt bei `layerholm`, Kontoname und Namensteilen.
- **Test-PDFs.** Die Beispielrechnungen für den Belegleser nennen in ihren Dokumentdaten jetzt Layerholm als Ersteller.
- **Geprüft:** Einheitstests, Prüfkette und alle Testläufe, darunter die Umstiegstests für install.sh, Datenbank, Umgebungsvariablen und Windows-Setup. **Nicht geprüft:** das Windows-Setup (Inno hat die beiden neuen Werte nicht übersetzt, nur der Quelltext ist getestet), die PowerShell-Skripte auf echtem Windows, https-einrichten.sh, das Proxmox-Skript und die neu geflashte Waage.

### Für Entwickler
Der Name aus der Zeit vor der Umbenennung steht im Quelltext nur noch dort, wo er eine alte Installation erkennt und weiterführt. Dort hält ihn je Laufzeit eine einzige Stelle: `lib/alter-name.js` in der App, `ALTER_NAME` in den Shell-Skripten, `$taskAlt` in den PowerShell-Skripten, `AlterName` im Windows-Setup. Kommentare, Tests, Testdaten, Werkzeuge und Handbuch nennen ihn nicht mehr.

## 10.12.2026: Sicherheit: Gast-Löschung, Außen-Sitzungen, Rechtstexte, Setup, Upload, Proxy

- **Gast löschen trifft keine fremden Drucke mehr.** Die App löst nur noch Drucke im Projekt des Wunsches. Drucke ohne Projekt bleiben unangetastet, auch bei gleichem Dateinamen, denn sie lassen sich nicht sicher einem Wunsch zuordnen. Vorschaubilder löscht sie nur, wenn kein anderer Druck dieselbe Datei nutzt.
- **Verschärfen beendet Außen-Sitzungen.** Schaltest du „von außen“ aus oder wählst eine strengere Absicherung, melden sich Gäste von außen ab, die die neue Regel nicht erfüllen (ohne Zwei-Faktor bzw. mit schwachem Kennwort). Sitzungen im Heimnetz bleiben.
- **Impressum und Datenschutztext ohne Steuerzeichen.** Die Pforte lehnt auch Richtungssteuerung, Zeilen- und Absatztrenner und C1-Zeichen ab. Die App entfernt sie schon beim Speichern.
- **Windows-Setup: Pforten-Ordner zuerst absichern.** Das Setup prüft den Ordner selbst (Link oder fremder Besitzer: weg bzw. beiseite gelegt, neu angelegt), setzt Besitz und Rechte, und prüft erst danach die Dateien. Vorher lag ein Zeitfenster zwischen Prüfung und Rechten.
- **Notfall-Sperre stoppt auch laufende Uploads.** Die Pforte prüft die Sperre noch einmal, bevor sie eine hochgeladene Datei ablegt: 503, nichts bleibt liegen.
- **HTTPS-Skript der Pforte: Caddy überschreibt `X-Forwarded-For`.** Der Block enthält `header_up X-Forwarded-For {remote_host}`. Ein vorhandener Block ohne die Zeile bleibt unverändert, das Skript warnt. Die HTTPS-Anleitung nennt die Einstellung auch für Nginx und andere Proxys.

## 10.12.2026: Gast löschen entfernt alles, Adressen höchstens 7 Tage

- **Angenommene Wünsche fallen mit dem Gast weg.** Vorher blieben sie ohne Namen als „gelöschter Gast“ stehen. Jetzt löscht die App alle Wünsche des Gasts, auch die angenommenen, samt Nachricht, Link, Verlauf, Foto, Datei (inklusive Vorschau in der Quarantäne), der Kopie in der Bibliothek, noch nicht gedruckter Aufträge in der Warteschlange und Terminen. Das gilt für das Löschen durch dich, die Selbstlöschung in der Pforte und abgelaufene Konten.
- **Deine Historie bleibt, ohne den Gast.** Projekte, Drucke im Druckarchiv, erledigte Einträge der Warteschlange, Kosten und Rollenverbrauch bleiben. Sie verlieren Namen, Wunsch-Nummer, Wunschtext, Gast-Datei und Vorschaubild und heißen dann „Projekt aus gelöschtem Wunsch“, „Druck aus gelöschtem Wunsch“ oder „Druckauftrag aus gelöschtem Wunsch“. Ein Satz in deinen eigenen Notizen, der den Namen mitten im Text nennt, bleibt unverändert.
- **Alte Reste räumt die App beim Start auf.** Wünsche früherer Gäste, die noch als „gelöschter Gast“ standen, löscht sie samt Dateien einmalig und schreibt eine Zeile ins Löschprotokoll („Alte Wünsche (Update)“).
- **Zurückspielen einer Sicherung.** Die Löschliste (nur Nummer und gesalzener Prüfwert) entfernt Gast und alle seine Daten danach erneut, jetzt auch die angenommenen Wünsche. Nach dem Zurückspielen leert die App zusätzlich das Schreibprotokoll der Datenbank.
- **Adressen höchstens 7 Tage.** Das Protokoll der App schreibt Anmeldeadressen nur noch gekürzt (letzte Stelle fehlt), ältere volle Adressen kürzt sie beim Start. Das Anmeldeprotokoll der Pforte löscht nach 7 Tagen, auch wenn ein größerer Wert gespeichert war; die Einstellung erlaubt höchstens 7. Die mitgelieferte Caddy-Konfiguration schreibt kein Zugriffsprotokoll.
- Nur mit Attrappen und Testdaten geprüft, nicht an einer echten Installation. Daten, die schon in älteren Sicherungen oder im Journal des Rechners stehen, bleiben dort bis zum Ende ihrer Aufbewahrung.

### Für Entwickler
- **Technik.** Neu `lib/gast-werkstatt.js` (Löschen der Werkstatt-Spuren eines Wunsches), `gemeinsam/ip-kuerzen.js` (zusätzliche gemeinsame Datei, in `pforte/lib/` bytegleich), Spalte `wishes.modell_aus_wunsch`. `secure_delete` und der Prüfpunkt `wal_checkpoint(TRUNCATE)` nach dem Löschen waren schon aktiv und sind jetzt durch einen Test belegt. Das Protokoll zwischen App und Pforte ist unverändert.

## 10.12.2026: Gast-Pforte: Kunden, Impressum, Datenschutzhinweis

- **Gäste sind auch Kunden.** Neuer Schalter unter *Einstellungen › Drucken für andere* (Vorgabe aus). Ab Werk gilt die Pforte für Freunde. Druckst du für Kunden, schaltest du ihn ein und trägst Impressum und Datenschutzerklärung ein. Beide Felder sind mit einem Beispieltext vorbefüllt, der Platzhalter in [eckigen Klammern] enthält. Solange einer drinsteht, zeigt die App einen Hinweis. Das ist keine Rechtsberatung: Lass den Text prüfen, bevor du ihn nutzt.
- **Pforte zeigt beide Texte nur bei „an“.** Unter `/impressum` und `/datenschutzerklaerung`, als reiner Text mit erhaltenen Zeilenumbrüchen, mit Links unter der Anmeldung. Ist der Schalter aus, gibt es die Seiten nicht, und die Pforte löscht die Texte.
- **Datenschutzhinweis der Pforte ergänzt.** Er nennt jetzt, wie lange Daten in Sicherungen bleiben (die Zahl der Monate kommt aus den Sicherungs-Einstellungen, Vorgabe rund 13), dass es eine Löschliste gibt und ein Zurückspielen gelöschte Gäste nicht zurückholt, dass die Internetadresse zum Schutz der Anmeldung nach 7 Tagen gelöscht wird, welche Dienste bei Zugang von außen Daten sehen (Reverse-Proxy, DynDNS-Anbieter, Zertifizierungsstelle) und was eine Selbstlöschung umfasst. Auskunft und Lösch-Texte stimmen damit überein.
- **Verantwortung klargestellt.** `DISCLAIMER.md`, Handbuch (Kapitel 14), Hilfe und `pforte/HTTPS-ANLEITUNG.md`: Wer die Pforte betreibt, ist selbst verantwortlich, nicht der Autor.
- **Technik.** `einstellungen_setzen` bekommt die optionalen Felder `gast_kunden`, `impressum`, `datenschutzerklaerung` (je höchstens 8000 Zeichen, nur Text) und `sicherung_monate`. Die Texte gehen nur bei „an“ mit; „aus“ meldet `gast_kunden: false`. Neue Wege: `GET /api/auth/rechtstexte` (öffentlich), `/impressum`, `/datenschutzerklaerung`. Keine neue Protokollnummer: Eine ältere Pforte ignoriert die Felder und zeigt dann keine Seiten; eine ältere App sendet sie nicht.
- Nur mit Attrappen und Einheitstests geprüft, nicht an einer echten Pforte.

## 10.12.2026: Datenpanne: Sicherheitsmeldungen und Notfall-Knopf für die Gast-Pforte

- **Neue Meldungsart „Gast-Pforte: Sicherheit“.** Ab Werk an, unter Einstellungen › Benachrichtigungen abschaltbar. Sie kommt auch in der Ruhezeit und, wenn du das eingestellt hast, zusätzlich per E-Mail. Höchstens eine Meldung je Art und Stunde, ohne Namen, Adressen und Inhalte. Auslöser: mehr Anmeldebremsen oder gesperrte Gast-Konten als vorher, Virenfund oder Ausfall des Virenscans, ein Konto mit mehr als 600 Abrufen in einer Stunde, ein Selbsttest, der die Trennung von App und Pforte als gebrochen meldet, und geänderte Programmdateien der Pforte ohne neue Version.
- **Notfall-Knopf „Pforte sperren“.** Auf der Seite Gäste im Bereich „Notfall: Datenpanne“, nur für Admins, mit Bestätigung auf der Seite. Alle Sitzungen enden, „Zugang von außen“ geht aus, offene Einladungen werden ungültig, die Pforte zeigt „Vorübergehend geschlossen“, auch im Heimnetz. Die Sperre übersteht Neustarts von App und Pforte. „Sperre aufheben“ nimmt nur die Sperre zurück; Zugang von außen wählst du neu.
- **Textvorlage für Gäste** mit Kopieren-Knopf im selben Bereich: was passiert ist, welche Daten, was wir getan haben, was die Gäste tun sollen.
- **Handbuch, Kapitel 27 „Notfall: Datenpanne“.** Schritte mit Befehlen für Protokoll und Sicherung, Hinweis auf die 72 Stunden bei Kunden. Keine Rechtsberatung. Dazu ein kurzer Eintrag in der Hilfe der App.
- **Technik.** Protokoll 9, Pforte 0.9.0: Befehl `notfall_sperre { an }`, in `/sync/ereignisse` die Felder `integritaet` und `notfall`, Zähler `virus` und `viel_abruf`. Pforte und App zusammen aktualisieren. Details in docs/architecture.md §5.11.
- Nur mit Attrappen und gegen eine lokale Pforte geprüft, nicht mit echtem Router, echtem Proxmox und echten Gästen. Das PDF-Handbuch ist noch nicht neu gebaut, die Seitenzahlen im Inhaltsverzeichnis stimmen erst danach.

## 10.12.2026: E-Mail: Zertifikat des Mailservers anheften

- **Mailserver im Heimnetz mit eigenem Zertifikat.** Ein NAS zeigt oft sein selbst ausgestelltes Standardzertifikat, dem die App zu Recht nicht traut. Scheitert die Test-Mail daran, zeigt die App unter dem Fehler Aussteller, Name, Ablaufdatum und Fingerabdruck. Du vergleichst den Fingerabdruck mit dem in deiner NAS (DSM › Sicherheit › Zertifikat) und tippst auf „Diesem Zertifikat vertrauen“. Nach einer Rückfrage merkt sich die App genau dieses Zertifikat und testet gleich noch einmal.
- **Sicher angeheftet.** Die normale Prüfung kommt weiter zuerst. Nur wenn sie scheitert, gilt die Verbindung, wenn der Fingerabdruck genau zum angehefteten passt. Das prüft die App direkt nach dem Aufbau der Verschlüsselung, bevor ein Befehl, Benutzer oder Passwort hinausgeht. Passt er nicht, bricht sie ab und sendet nichts. Ohne angeheftetes Zertifikat bleibt alles wie vorher. Die Anmeldung über eine unverschlüsselte Verbindung bleibt gesperrt.
- **Vergessen.** Unter dem Formular steht „Angeheftetes Zertifikat“ mit „Vergessen“. Ändern sich Mailserver oder Port, fällt es von selbst weg. Anheften und Vergessen stehen im Protokoll (Mailserver und Kurzform des Fingerabdrucks).
- Nur mit Attrappen geprüft (Schein-Mailserver mit TLS auf dem eigenen Rechner), nicht an einem echten NAS.

### Für Entwickler
- **Technik.** Neue Einstellung `smtp_pin` (SHA-256-Fingerabdruck, nur Admin über `PUT /api/mail/config { pin }`, leer vergisst). `POST /api/mail/test` liefert bei einem Zertifikatsfehler (502) zusätzlich `zertifikat` (`fingerprint256`, `name`, `aussteller`, `gueltig_von`, `gueltig_bis`, `fehler`); dafür liest die App das Zertifikat nach dem Handshake und trennt sofort. Der Vergleich steht in `lib/mail-zertifikat.js`. Die Einstellung bleibt beim Zurückspielen einer Sicherung aktuell wie die übrigen Mail-Angaben.

## 10.12.2026: E-Mail: Fehler beim Mailserver bleiben lesbar

- **Fehler bleibt stehen und lässt sich kopieren.** Schlug Speichern oder die Test-Mail unter *Benachrichtigungen & E-Mail › E-Mail-Versand* fehl, verschwand die Meldung nach ein paar Sekunden. Jetzt steht der volle Fehlertext zusätzlich in einem Kasten unter den Knöpfen, markierbar und mit „Kopieren“. Er bleibt, bis ein neuer Versuch klappt. Dann steht dort „Test-Mail an … geschickt“ mit Uhrzeit.
- **Hinweis darüber, was zu tun ist.** Häufige Fälle erklärt die App in einem Satz: Zertifikat, dem die App nicht traut (z. B. Standardzertifikat eines NAS, selbst ausgestellt, Name passt nicht), Anmeldung abgelehnt, Mailserver nicht erreichbar, Port und Verbindung passen nicht zusammen. Die Zertifikate werden weiter immer geprüft.
- **Server-Protokoll.** Scheitert eine Test-Mail oder ein Mailversand, steht eine Zeile mit Mailserver, Port, Verbindung und Fehler im Protokoll. Passwort, Anmeldezeilen und Empfänger stehen nicht darin und auch nicht im angezeigten Fehler.
- Nur mit Attrappen geprüft (Schein-Mailserver auf dem eigenen Rechner), nicht an einem echten Mailserver.

### Für Entwickler
- **Technik.** Die Antwort auf `POST /api/mail/test` und `/api/mail/beleg` trägt bei Fehlern (502) zusätzlich `hinweis`. Die Zuordnung steht in `lib/mail-fehler.js`.

## 10.12.2026: Zubehör umbenennen

- **Bezeichnung auf der Seite Zubehör ändern.** War ein Artikel falsch beschrieben, ging das bisher nur über die Seite Kosten. Jetzt öffnest du den Posten unter *Lager › Zubehör* und tippst auf „✎ Bezeichnung …“. Der Name ist die Bezeichnung des Kostenpostens, die neue steht deshalb auch unter Kosten und in der Auswertung. Es bleibt ein Posten, nichts zählt doppelt.
- **Technik.** `PUT /api/zubehoer/<id>` nimmt zusätzlich `description` (getrimmt, ohne Steuerzeichen, nicht leer, wie bei Kosten begrenzt). `description` und `pack_qty` gehen einzeln oder zusammen, ein fehlendes Feld bleibt unverändert. Rechte wie bisher: schreiben wie bei Kosten, „Nur ansehen“ bekommt 403. Offline vormerken lässt sich diese Anfrage nicht, wie auch die übrigen Zubehör-Änderungen.
- Nur mit Attrappen geprüft, nicht im echten Betrieb.

## 10.12.2026: Anmeldeadresse für Gäste

- **Einladungstext nennt die feste Adresse.** Der Einladungslink gilt nur einmal, danach wusste ein Gast nicht, wie er wieder auf die Seite kommt. Der Text für WhatsApp, Mail, Teilen und Kopieren enthält jetzt zusätzlich „Später meldest du dich hier an: https://…/gast (Lesezeichen setzen).“ Fehlt die Adresse der Pforte, bleibt der Satz weg.
- **Anmeldeseite auf der Seite Gäste.** Die eingetragene Adresse bleibt sichtbar, mit „Kopieren“ und „Ändern“. Bisher verschwand das Feld nach dem Speichern.
- Nur mit Attrappen geprüft, nicht an einem echten Gast.

## 10.12.2026: E-Mail: Mailserver wieder erreichbar, Meldungen zusätzlich per Mail

- **Fehler behoben: Mailserver fehlte nach dem Einschalten.** Schaltest du die Funktion „E-Mail“ unter Einstellungen › Funktionen ein, baute sich die Seite nicht neu auf. Der Kanal „E-Mail“ und der Abschnitt „E-Mail-Versand (Mailserver)“ unter *Meldungen & Verbindungen › Benachrichtigungen & E-Mail* erschienen erst nach dem nächsten Öffnen der Einstellungen, unabhängig vom gewählten Kanal. Jetzt baut sich die Seite nach jedem Funktionsschalter und nach einem Wechsel der Nutzungsart neu auf (Scrollstand und offene Gruppen bleiben). Die Gruppe ist auch sichtbar, wenn nur „E-Mail“ an ist.
- **Neu: Meldungen zusätzlich per E-Mail.** Neben ntfy oder Telegram gibt es das Häkchen „Meldungen zusätzlich per E-Mail“ (nur mit der Funktion „E-Mail“, Vorgabe aus). Jede Meldung geht dann an den gewählten Weg und als Mail an die Adresse unter „Meldungen an“ (leer: Absender-Adresse). Ruhezeit und Meldungsarten gelten für beide. Scheitert die Mail, kommt die Meldung trotzdem an; der Fehler steht unter „Letzter Fehler“. Der Kanal „E-Mail“ allein bleibt möglich.
- **Technik.** Einstellung `notify_email_extra`, in `PUT /api/notify/config` das Feld `email_extra`; ohne die Funktion „email“ wirkt sie nicht. Rechnungen und Angebote per Mail (`POST /api/mail/beleg`) sind unverändert.
- **Fehler behoben: Ruhezeit griff nie.** Die App las die aktuelle Stunde mit Node 24 als „18 Uhr“ statt 18 und erkannte die Ruhezeit deshalb nicht. Meldungen kamen auch nachts sofort. Dasselbe betraf die Trocknungs-Empfehlung. Jetzt liest sie die Stunde als Zahl.

## 10.12.2026: Zugang von außen auf der Seite Gäste

- **Neuer Bereich „Zugang von außen“** auf *Mehr › Gäste*. Du wählst: *Aus (nur Heimnetz)*, *An, mit Zwei-Faktor* (Code aus einer Authenticator-App, empfohlen) oder *An, mit sicherem Passwort* (ohne Zwei-Faktor). Seit der Umstellung auf die Pforte konnte die App beide Schalter der Pforte nicht mehr setzen, Gäste von außen bekamen beim Anmelden 403 „nur Heimnetz“. Die Stufe „keine“ bietet die App nicht an.
- **Lockern nur nach Bestätigung.** Von „aus“ auf „an“ und von Zwei-Faktor auf sicheres Passwort fragt die Seite im Seiteninhalt nach, der Server verlangt `bestaetigt: true` (sonst 400). Verschärfen geht ohne Rückfrage.
- **Bestehende Installationen bleiben, wie sie sind.** Solange du nichts gewählt hast, schickt die App `von_aussen` und `absicherung` nicht mit und lockert nichts. Eine gewählte Stufe geht bei jeder Änderung und nach jedem Abgleich oder Neuaufbau einer Pforte hinaus. Die Seite zeigt, was die Pforte gerade gesetzt hat, oder „Pforte nicht erreichbar, die Einstellung wird beim nächsten Abgleich gesendet“.
- **Technik.** Einstellungen `pforte_von_aussen` und `pforte_absicherung`, Route `GET|PUT /api/pforte/zugang` (nur Admin), Protokollzeile bei jeder Änderung. Von außen erreichen Gäste die Pforte nur über einen HTTPS-Proxy. Passkey und Anmeldung per Fingerabdruck gibt es noch nicht. Mit Attrappen geprüft, nicht an einer echten Pforte.

## 10.12.2026: Alte Namen entfernt

- **Datenbank.** Eine Datei mit dem alten Namen wird beim Start einmalig in `layerholm.db` umbenannt, samt `-wal` und `-shm`. Vorher legt die App eine Sicherung an (`vorher-update-umbenennung-…`, unter „Stand vorher“). Sie benennt nur um, wenn kein anderer Prozess die Datenbank offen hat. Liegen beide Dateien da, bleibt alles unberührt, `layerholm.db` gilt und das Protokoll warnt.
- **Zurückrollen.** Die vorige Fassung findet `layerholm.db` selbst. Für eine Fassung vor der Umbenennung benennt `install.sh --zurueck` die Datei zurück.
- **Home-Assistant-Add-on.** Ordner und Kennung heißen jetzt `layerholm`, die Druckdateien liegen in `share/layerholm`. Home Assistant behandelt es als zweites Add-on mit leerem Speicher: Daten per Umzugspaket übernehmen, das alte danach deinstallieren (Add-on-Hinweise, Abschnitt „Umstieg“). Entitäten heißen im neuen `sensor.layerholm_…`.
- **Bestehende Installationen** behalten die Namen von Entitäten und Messwerten, damit Automationen weiterlaufen.
- **Hilfe, Handbuch und Hefte** sprechen nur noch von Layerholm. Die Waage 2.0 gilt als „läuft“, die CFS-Zeichnungen stehen im Handbuch.

## 10.12.2026: Waage blättert durch alle Rollen, Lagerort für Zubehör

- **Waage (Stufe 2): Rollen seitenweise.** `POST /api/scale/recent` nimmt `offset` an und liefert 8 Rollen plus `more`, `next` und `total`. Erst kommen alle angebrochenen Rollen (zuletzt gewogene oben, dann nach Name), danach die neuen (mit `new: true`). Leere fehlen. Gewählt werden darf jede nicht leere Rolle, nicht mehr nur die der ersten Seite. Ohne `offset` kommt die erste Seite wie bisher. Nicht an der echten Waage geprüft: Die Firmware kennt `offset` noch nicht.
- **Neue Art Lagerort: „Zubehör und Ersatzteile“.** Beim Anlegen eines Lagerorts wählbar, z. B. für die Schublade der Panda-Station. Dort liegt kein Filament: Der Ort fehlt in jeder Rollen-Auswahl. Düsen und Kleinteile lassen sich ihm zuordnen. Bestehende Lagerorte bleiben Filament-Lager.

## 10.12.2026: Gäste nur über die Pforte

- **Gäste laufen nur noch über die Pforte.** Die Benutzerverwaltung kennt Admin, Mitarbeiter (Rolle Werkstatt) und Ansicht. Die Rolle Gast lässt sich dort nicht mehr anlegen (die Schnittstelle antwortet 400). Es gibt keinen Einladungsweg und keine Gast-Seite mehr in der App.
- **Alte App-Gäste werden beim Update entfernt.** Ihre offenen Wünsche (Stand Neu, Geändert, Rückfrage, Abgelehnt, Zurückgezogen) werden samt Foto, Datei und Verlauf gelöscht. Angenommene Wünsche bleiben ohne Namen („gelöschter Gast“) stehen. Das Löschprotokoll hält den Vorgang fest, und der Admin bekommt einmal die Meldung „N alte App-Gäste und M offene Wünsche entfernt; angenommene Wünsche bleiben ohne Namen. Gäste laufen jetzt über die Pforte.“ Wer weiter Gäste will, richtet die Pforte ein und lädt sie dort neu ein.
- **Umzug entfernt.** Der Umzug der Gäste in die Pforte und zurück entfällt, ebenso die Einstellungen `gast_ort`, `gast_sperre_tage` und `gast_loesch_tage` und die Funktion „Einladungen für Freunde“. „Pforte neu aufbauen“ bleibt.
- **Seite „Gäste“.** Menü und Seite heißen überall nur noch „Gäste“ (vorher „Gäste der Pforte“). Ohne verbundene Pforte steht dort keine Einladung, sondern je Installationsart, wie du die Pforte einschaltest (Linux, Windows, Docker, Home-Assistant-Add-on), und der Hinweis, dass sie auch nur intern laufen darf. Der Einrichtungs-Assistent fragt, ob Gäste nur im Heimnetz oder auch von außen kommen sollen.
- **Protokoll 8, Pforte 0.8.0.** Die Wege `/sync/umzug-*` entfallen, `/sync/neuaufbau-wuensche` löst `/sync/umzug-wuensche` ab. Eine Pforte 0.7.0 kennt den neuen Weg nicht, darum steigt die Nummer. Pforte und App immer zusammen aktualisieren.

## 10.12.2026: Gast-Pforte: weitere Fehler behoben

### Zweite Nachbesserung

- **Ein Weg für jeden Gast der Pforte.** Gäste, die vom Umzug stammen, stehen jetzt wie die in der Pforte eingeladenen in der Liste „Gäste“. Sperren, Entsperren, Verlängern, Dauerhaft und Löschen in *Konto & Benutzer* gehen für sie an die Pforte (Befehl oder Warteschlange, Sitzungen dort beendet). Rolle, Passwort und Zwei-Faktor dieser Gäste lassen sich in der App nicht ändern (409). Die Fristen der App sperren und löschen sie nicht mehr. Bestehende Umzüge bekommen ihren Eintrag beim Start nachgetragen. Nach einem Rückweg gehören die Gäste wieder der App.
- **Zurückspielen.** Eine ältere Sicherung ersetzt weder die Liste der Pforten-Gäste noch Warteschlangen, Umzugsstand und Löschprotokoll. Löschungen, die die Löschliste danach erneut ausführt, stehen im Löschprotokoll (Art „zurückgespielt“). Der Neuaufbau gleicht die Liste mit den Kapseln ab, trägt fehlende Zeilen nach und meldet Abweichungen.
- **Fristen in der Auskunft.** Für Gäste nennt die Auskunft die Dauer ab dem Einlösen und die Löschung 30 Tage nach Ablauf. Hilfe und Handbuch sagen es ebenso.
- **Selbstlöschung.** Die Grenze von 3 je Stunde gilt auch nach einem Neustart. Wartende Selbstlöschungen stehen in der Liste der offenen Löschungen (Art `selbst_wartend`).
- **Pforte.** Unter HTTPS gilt nur das Cookie mit `__Host-`. Sperren Fehlversuche einen Kontonamen, steht die Kontonummer im Protokoll, und der Inhaber bekommt eine Meldung.
- **Journal geleert.** Nach Gast-Löschungen und alle sechs Stunden leeren App und Pforte das Journal ihrer Datenbank (`wal_checkpoint(TRUNCATE)`).
- **Auskunft des Gasts in der Pforte** zeigt Zeiten als Datum, deutsche Bezeichnungen, Zwecke, Empfänger, Fristen, Rechte und Beschwerderecht. `?format=text` liefert denselben Inhalt als Text.
- **Weiteres.** `install.sh --zurueck` startet die Pforte wieder, wenn sie lief. Ein Ziel außerhalb der Schreibpfade (EROFS) ergibt den Hinweis auf `ReadWritePaths` ohne Pfad. Der Druckordner bleibt mit `druckordner_privat` auch nach dem Start der App privat. Eine Nachricht an einen gelöschten Gast ist nicht mehr möglich (409). Die Zahl der Kopien vor Updates (bis zu fünf) steht in Datenschutztext und Verarbeitungsverzeichnis; alte `vor-beispieldaten`-Kopien lassen sich unter Daten aufräumen löschen.

### Erste Nachbesserung

- **Neuaufbau mit Stand der App.** Gesperrte, verlängerte und dauerhafte Konten kommen nach einem Neuaufbau mit ihrem Stand zurück; ein gesperrter Gast kann sich nicht mehr anmelden. Die Pforte meldet Sperre, Freigabe, Verlängerung und Dauerhaft als Ereignis, die App zieht ihre Kapsel nach.
- **Zu späte Änderung.** Ändert ein Gast nach dem Annehmen irgendein Feld (auch Farben, Notiz, Zweck, Wunschtermin), gilt die Fassung der Werkstatt. Dafür trägt die Fassung dieser Felder. Eine ältere Pforte lehnt die neuen Fassungsfelder ab: Pforte und App zusammen aktualisieren.
- **Selbstlöschung.** Eine wartende Selbstlöschung steht schon beim Vormerken in der Löschliste. Beim Löschen eines Gasts verliert auch der Pforten-Verweis der Wünsche seine Angaben.
- **Pforte startet mit Netzen.** `PFORTE_INNEN_NETZE` mit Präfix (`/24`, `/64`) wird angenommen.
- **Anmeldung.** Nach richtigem Passwort meldet die Pforte „gesperrt“ oder „abgelaufen“ (`fehler_code`), bei falschem Passwort bleibt die Antwort unverändert. Die Warteschlange vor der Passwortprüfung ist auf 50 begrenzt, darüber gibt es sofort 429.
- **Auskunft für Gäste.** Der angemeldete Gast holt den Pforten-Teil seiner Daten mit `GET /api/auth/auskunft`. Die Auskunft der App nennt jetzt zweite Farbe, Wunschtermin und Abholung, Verantwortlichen mit Kontakt, Zwecke, Fristen, Rechte und weitere Orte (Sicherungen, Protokolle, Löschliste, Ereignisse).
- **Löschprotokoll** zeigt mit `?alle=1` alle Einträge.
- **Klarname in Ereignissen** fällt nach 7 Tagen weg, auch wenn die App nicht quittiert.
- **Datenbank der App** überschreibt gelöschte Inhalte (`secure_delete`).
- **Linux-Dienst.** `/mnt` und `/media` sind für die App schreibbar; ein schreibgeschütztes Ziel ergibt eine verständliche Meldung (507). clamd bekommt `AlertExceedsMax yes`.
- **Texte.** Datenschutztext, Löschtext und Verarbeitungsverzeichnis nennen das Journal der Pforte, kurzlebige Zähler und den Namen in wartender Löschung und Kapsel.
- **Fristen** zählen in Tagen zu 24 Stunden (Anleitung).

- **Selbstlöschung mit Warteschlange.** Mehr als 3 Selbstlöschungen je Stunde verfallen nicht mehr: Die App arbeitet sie in der nächsten freien Stunde ab. Der Text für den Gast stimmt damit.
- **Kontodauer ab dem Einlösen.** Ein Pforten-Konto läuft frühestens ab dem Einlösen der Einladung ab, nicht schon ab dem Einladen.
- **Sperren mit Warteschlange.** Antwortet die Pforte nicht, merkt die App die Sperre vor und holt sie nach, wie bei der Löschung.
- **Neue Wünsche aus der Pforte starten immer als „neu“.** Den Stand bestimmt die Werkstatt. Nach dem Annehmen zeigt die Gast-Ansicht die Fassung der App; eine zu späte Änderung des Gasts meldet die App dem Gast und zeigt dir einen Hinweis am Wunsch.
- **Zeitzone.** Die Pforte rechnet Fristen und Termine in der Zeitzone der App (`TZ_DISPLAY`, ab Werk Europe/Berlin).
- **Klarname aus Ereignissen.** Sobald die App ein Ereignis quittiert hat, entfernt die Pforte den Namen daraus.
- **Passwortprüfungen** der Pforte laufen asynchron und sind je Konto gebremst.
- **API-Schlüssel** dürfen Gästen der Pforte keine Nachrichten schicken und keine Wünsche von Gästen löschen.
- **HSTS und `__Host-`-Cookie** gibt es nur, wenn die Pforte über HTTPS läuft.
- **Docker und Add-on:** Jeder Gast zählt ab Werk als „außen“, als „innen“ nur Netze aus `PFORTE_INNEN_NETZE`. Das Add-on hat die neue Option `druckordner_privat` (ab Werk aus) für einen Druckeingang, in den nur die App schreibt.
- **Virenscan streng.** Mit eingetragenem `PFORTE_CLAMD` ist `PFORTE_CLAMD_STRENG` ab Werk an. Der Selbsttest der Pforte nennt den Stand des Sofortscans.
- **Gehärteter Dienst unter Linux.** `install.sh` setzt für den App-Dienst zusätzlich `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectKernelLogs`, `RestrictSUIDSGID` und `LockPersonality` und nennt die Schreibpfade.
- **Protokoll 7, Pforte 0.7.0.** `/sync/stand` trägt die Fassung der App (Feld `fassung`), damit der Gast nach dem Annehmen die Fassung der Werkstatt sieht. Pforte und App immer zusammen aktualisieren; ein Teil-Update zeigt die Meldung „unterschiedliche Versionen“.
- **Nachvollziehbare Stände.** Die Pforte schreibt je Stand eine Zeile (`stand_gesetzt`, `stand_abgelehnt`), die App je gesendetem Stand einen Eintrag (Info). Lehnt die Pforte einen Stand ab, zeigt dir die Seite *Gäste* einen Hinweis.
- **Waage:** „Alle anzeigen“ in den Einstellungen zeigt bis zu 500 Messungen (vorher 20).
- **Dokumentation:** Regel und Tabelle für die Protokollversion, Checkliste für Wunschfelder, Löschliste für Gäste, vollständigeres Verarbeitungsverzeichnis, Hilfe zu Gästen der Pforte.
- **Nicht an echten Geräten geprüft:** die Härtung des Dienstes (kein echtes Linux), der Add-on-Schalter und `PFORTE_INNEN_NETZE` unter echtem Docker, `install.sh` auf echtem Linux, Windows-Dienst.

## 09.12.2026 (5) – Gast-Pforte: Fehler behoben

- **Update und Rückweg beider Teile.** Startet die neue Pforte nicht, rollt `install.sh` App und Pforte gemeinsam zurück. `--zurueck` prüft die Pforte mit und nennt den Ausweg, wenn ihre Datenbank schon ein neueres Schema hat.
- **Alarm.** Antwortet die Pforte länger als 10 Minuten nicht, kommt eine Meldung, bei Rückkehr eine Entwarnung. Einzeln abschaltbar unter den Meldungsarten.
- **Gast löscht sich selbst.** Die App löscht dann auch ihren Teil (Nachrichten, Links, Fotos, Dateien, offene Wünsche), höchstens 3 Gäste je Stunde, mit Protokoll. Abgelaufene Pforten-Konten löschen den App-Teil ebenfalls. Schalter `pforte_gast_loeschen`.
- **Eine Einladung.** Gäste lädst du nur noch auf der Seite *Gäste* ein. Sie hat vier Reiter: Gäste, Umzug, Fristen und Löschungen, Materialberatung.
- **Neues Aussehen** der Gast-Seiten (Petrol und Sand, dunkler Modus, Termin vorn).
- **Home-Assistant-Add-on.** Die Kopie der Datenbank für die HA-Sicherung ist nur für die App lesbar (Rechte 600), die Pforte darf sie nicht lesen. Die Dokumentation beschreibt die Pforte im Add-on, den Watchdog-Schalter und den fehlenden Virenscanner.
- **ClamAV auf kleinen Geräten.** Unter rund 3,5 GB Arbeitsspeicher lädt clamd Signaturen nicht gleichzeitig nach. Die Anleitung nennt den Bedarf (rund 1 GB, kurz bis 2 GB).
- **Dokumentation:** vollständiger Datenschutzhinweis für Gäste, Verarbeitungsverzeichnis mit allen Daten der Pforte, HTTPS-Anleitung mit Proxy-, DynDNS- und Zertifikatsprotokollen, Handbuch mit Schlüssel erneuern, Pforte neu aufbauen und Rückweg.
- **Nicht an echten Geräten geprüft:** install.sh auf echtem Linux, Windows-Dienst, reiner Docker.

## 09.12.2026 (4b) – Gast-Pforte: Wünsche, Dateien, Umzug, Abholung (nachgetragen)

- **Wünsche und Nachrichten.** Gäste stellen Wünsche und schreiben Nachrichten, die App legt sie an.
- **Dateien.** 3MF und STL an einem Wunsch, mit Sofortscan über clamd und zweiter Prüfung in der App. Ab Werk aus.
- **Umzug.** Gäste, Wünsche und Nachrichten ziehen mit einem Klick zur Pforte und zurück.
- **Abholung, Termin, Foto, Fragenkatalog.** Ab Werk aus.
- **Alle vier nur mit Attrappen und Testprozessen geprüft**, nicht an echten Geräten.

## 09.12.2026 (4) – Gast-Pforte: neu aufbauen, Auskunft, Löschen

- **Pforte neu aufbauen.** Nach einem Zurückspielen oder bei verlorener Pforte baut die App Konten, Wünsche und Verlauf aus ihren eigenen Daten wieder auf. Von selbst oder per Knopf. Gelöschte Gäste kommen nicht zurück.
- **Auskunft über beide Teile.** Je Datenart steht, wo sie liegt. Ist die Pforte nicht erreichbar, holt die App ihren Teil später nach.
- **Löschen in der richtigen Reihenfolge.** Erst die Pforte, dann die App, dann die Löschliste. Geht die Pforte nicht, bleibt der Auftrag in der Warteschlange, das Konto steht rot als „Löschung ausstehend“. Das Löschprotokoll zeigt Zeit und Zähler.
- **Löschfristen einstellbar** unter *Drucken für andere*.
- **Sicherung.** Der Pforten-Ordner ist im Home-Assistant-Add-on ausgenommen.
- **Nicht an echten Geräten geprüft.** Alles lief nur gegen Test-Pforten als Prozess.

## 09.12.2026 (3) – Gast-Pforte überall installierbar

- **Pforte im Paket.** Linux, Docker, Home-Assistant-Add-on und Windows-Setup bringen die Pforte mit. Sie bleibt ab Werk aus.
- **Linux:** `install.sh` richtet Benutzer, Ordner (750), Dienst, Schlüssel und die Einstellungen der App ein. Update: Pforte zuerst, dann App, mit Rückweg.
- **Update ohne Fehlerzähler.** Treffen eine App und eine Pforte mit verschiedener Protokollversion aufeinander, zählt die App das nicht als Fehler.
- **Selbsttest der Trennung.** Die Pforte meldet, ob sie die Daten der App lesen kann. Die App zeigt eine Warnung.
- **HTTPS-Hilfe:** `pforte/pforte-https.sh` für Caddy.
- **Nicht an echten Geräten geprüft:** reiner Docker-Container und das fertig gebaute Windows-Setup. Das Add-on und die Dienst-Schritte unter Windows liefen auf einem Testrechner.

## 09.12.2026 (2) – USB-Scanner

- **Karton scannen, fertig.** Ein Handscanner, der sich als Tastatur meldet, funktioniert jetzt überall in der App. Im Wareneingang legt jeder Scan die Position an, jeder weitere derselben Sorte zählt die Anzahl um 1 hoch. In der Inventur wird die Rolle abgehakt, sonst zeigt das Lager die Sorte.
- **Erkennung am Tempo.** Nur schnelle Zeichenfolgen mit Enter gelten als Scan, normales Tippen nie. Der Code landet nicht in dem Feld, in dem der Cursor steht. Abschalten: Einstellungen › Funktionen › USB-Scanner.
- **Noch nicht mit einem echten Scanner geprüft.**

## 09.12.2026 – Der Name der Mehrfarb-Einheit folgt deinen Druckern

- **AMS, wenn du nur Bambu hast.** Stehen nur Bambu-Drucker in der App, heißt es überall AMS: im Reiter unten, in den Knöpfen („Ins AMS legen“), in der Hilfe und in den Meldungen. Nur Creality mit CFS ergibt CFS. Bei gemischten Druckern und ohne Drucker bleibt es „Mehrfarb-Einheit“, der Reiter heißt dann „AMS/CFS“.
- **Selbst festlegen.** Unter Einstellungen › Drucker & AMS wählst du den Namen: Automatisch, AMS, CFS oder Mehrfarb-Einheit.
- **Bleibt neutral:** das gedruckte Handbuch (PDF) und die Texte in Kommentaren und Dateien außerhalb der App.

## 08.12.2026 (10) – Begriffe für alle Hersteller

- **Mehrfarb-Einheit statt AMS.** Wo kein bestimmtes Gerät feststeht, heißt das Gerät mit den Fächern „Mehrfarb-Einheit“. Bei einem Bambu-Drucker steht weiter AMS, beim Creality K2 CFS. Der untere Reiter heißt jetzt „Fächer“.
- **Ein Hinweis für alles Ungeprüfte.** Was nicht an einem echten Gerät lief, trägt überall denselben Satz: „Nicht an echtem Gerät geprüft.“ Geprüft sind die Bambu H2C, AMS HT, AMS 2 Pro, Shelly Plug, Shelly Leiste und die Waage mit Firmware 2.0.
- **In den Einstellungen** steht der Hinweis neben der Auswahl: bei Druckermodell, Typ der Mehrfarb-Einheit und Art der Steckdose. Er wechselt mit der Auswahl.
- **Hilfe und Anleitung** nennen die Geräte entsprechend. Die Gruppe „Drucker & AMS“ heißt „Drucker & Mehrfarb-Einheiten“.

## 08.12.2026 (9) – Neuer Name: Layerholm

- **Neuer Name.** Die App heißt jetzt Layerholm. Das gilt für Oberfläche, Titel, Hilfe, Handbuch, Mails, Benachrichtigungen, PDF-Angaben, Gast-Pforte, Pakete und Installationsskripte. Neue Pakete heißen `layerholm.tar.gz`, `layerholm-ha-addon.tar.gz` und `Layerholm-Setup.exe`.
- **Stil für neue Geräte.** Unter Einstellungen › Darstellung wählt der Admin, mit welchem Stil Geräte starten, die noch keinen eigenen gewählt haben.
- **Neue Installationen** bekommen Dienst, Benutzer, Ordner und Datenbank mit dem Namen `layerholm`, die Adressen `layerholm.home` und `layerholm.fritz.box` und die Zertifikatsdateien `layerholm.crt` und `layerholm.key`.
- **Umgebungsvariablen:** Neu heißen sie `LAYERHOLM_…`. Die Namen mit der früheren Vorsilbe gelten weiter, wenn die neue fehlt.
- **Webhooks:** Neben `X-Layerholm-Event` und `X-Layerholm-Signature` kommen die beiden früheren Kopfzeilen mit dem alten Namen weiter.
- **Sicherungsdateien:** Neue heißen `layerholm-…`. Alte mit dem früheren Namen vorn werden weiter erkannt, aufgeräumt und zurückgespielt. Umzugspakete aus beiden Zeiten lassen sich einspielen.
- **QR-Codes und NFC-Chips** funktionieren unverändert. Die Pfade `/R/` und `/F/` und die eingetragene Adresse für QR-Codes ändern sich nicht.

**Für bestehende Installationen**

Du musst nichts tun. Daten, Konten, Einstellungen und QR-Codes bleiben, wie sie sind.

- **Linux (install.sh):** Das Skript sichert vorher Datenbank, Einstellungen, Dienstdatei, Samba- und Caddy-Konfiguration in `/root/` unter dem früheren Namen mit dem Zusatz `-vor-umzug-….tar.gz` (ohne Fotos, Bibliothek und Archiv, die ziehen nur um) und benennt dann Programm- und Datenordner, Dienst, Benutzer und Einstellungsdatei um (`/opt/layerholm`, `/var/lib/layerholm`, `/etc/default/layerholm`). Die Datenbank behält zunächst ihren früheren Dateinamen. So findet auch die vorige Fassung ihre Daten, und `--zurueck` bleibt möglich. Der frühere Dienstname bleibt als zweiter Name erhalten. Die früheren Adressen (`.home`, `.fritz.box` und der Kurzname) gelten im Caddy weiter, die neuen kommen dazu. Zertifikate behalten ihre Dateinamen.
- **Gast-Pforte:** Der systemd-Dienst der Pforte ist ein manuell eingerichteter. Hast du ihn eingerichtet, passt du Pfade und Benutzer von Hand an (`pforte/layerholm-pforte.service` zeigt die neuen Namen). install.sh weist darauf hin.
- **Docker:** Das Abbild und der Container heißen jetzt `layerholm`. Zum Umstieg führst du im alten Ordner `docker compose down` aus, verschiebst den Ordner `daten` in den neuen Ordner und startest dort `docker compose up -d --build`. Die Schritte stehen am Anfang von `docker-compose.yml`.
- **Windows:** Das neue `Layerholm-Setup.exe` erkennt die alte Installation, entfernt den Dienst mit dem früheren Namen und die alten Firewall-Regeln und richtet den Dienst „Layerholm“ ein. Der bisherige Datenordner (zum Beispiel unter `C:\ProgramData`) bleibt unverändert in Benutzung. Das Programm liegt beim Update im bisher gewählten Ordner. Läuft die neue Fassung nicht, stellt das Setup wie bisher die alte wieder her.
- **Home Assistant:** Das Add-on heißt Layerholm, behält aber Kennung und Ordner des früheren Namens. Mit einer neuen Kennung hätte Home Assistant ein zweites Add-on mit leerem Speicher angelegt. Die Sensoren heißen bei bestehenden Installationen weiter wie bisher, die MQTT-Themen und die Prometheus-Werte behalten ihren früheren Anfang. Das Gerät in Home Assistant trägt jetzt den Anzeigenamen Layerholm.
- **Adresse für QR-Codes:** Eine eingetragene Adresse mit dem früheren Namen bleibt gültig. Sie funktioniert, solange der Name im Netz erreichbar ist (Caddy und mDNS behalten ihn).
- **GitHub:** Die Adresse des Projekts auf GitHub steht in Hinweisen und Problem-Formularen noch unter dem alten Namen.

**Geprüft:** Einheitstests und Prüfkette, der Linux-Umstieg mit Attrappen für systemd, usermod, Samba und Caddy, der Rückroll bei kaputter neuer Fassung, Stil-Auswahl und QR-Adresse in einem Testserver. **Nicht geprüft:** echtes Debian mit systemd, Samba und Caddy, die Windows-VM (Setup-Skript nur als Quelltext getestet), Home Assistant, der Docker-Umstieg, neu erzeugte PDF-Hefte.

## 08.12.2026 (8) – Status zeigt, ob die App gesund ist

- **Status › Kamerafehler:** Die Zeile „Kamera …“ unter *Drucker* verschwindet von selbst, wenn der letzte Fehler 15 Minuten zurückliegt. Bisher blieb sie stehen, solange niemand die Kamera abfragte. Auf der Zeile gibt es den Knopf *Zurücksetzen* (nur Admin, nur für diesen Drucker). Der Text sagt, was zu tun ist: bei Bambu am Drucker „LAN-Liveview“ einschalten, sonst Adresse der Kamera prüfen. *Öffnen* führt zur Druckerkarte in den Einstellungen, dort liegt „Kamera testen“. Nur gegen Attrappen geprüft, nicht an einer echten Kamera.
- **Status › Hinweise aus dem Betrieb:** Druckwünsche und Kleinteile unter Mindestmenge bleiben auf der Seite sichtbar, zählen aber nicht mehr als Hinweis. Sie färben das große Symbol nicht mehr gelb und machen aus „Alles läuft“ kein „Läuft – mit Hinweisen“. Sie tragen ein graues „i“. Der Telegram-Befehl /system listet sie ebenfalls nicht mehr als Warnung.
- **Status › Kurztext oben rechts:** „3 Fehler“ bzw. „2 Hinweise“ lässt sich anklicken (auch mit Enter oder Leertaste). Es springt zur ersten Fehlerzeile, sonst zur ersten Hinweiszeile, und hebt sie kurz hervor. Auf anderen Seiten bleibt der Kurztext einfacher Text. Betriebshinweise (`info`) zählen darin nicht mit.

## 08.12.2026 (7) – Neuer Stil „Layerholm“ und neues Symbol

- **Stil „Layerholm“:** Petrol, Sand und ein Hauch Orange, hell und dunkel. Die Seitenleiste am PC und Tablet ist Petrol mit dem Logo oben. Am Handy steht die Bildmarke vor dem Seitentitel. Du wählst ihn unter Einstellungen › Darstellung. Alle zehn bisherigen Stile bleiben wählbar und sehen aus wie vorher.
- **Durchscheinend:** Unter den Stil-Kacheln erscheint bei Layerholm der Schalter „Durchscheinend“. Karten und Leisten werden milchig, dahinter laufen weiche Farbflecken. Der Schalter gilt je Gerät, wirkt sofort und bleibt nach dem Neuladen.
- **Neue Installationen starten mit Layerholm.** Bestehende Installationen und zurückgespielte Sicherungen bleiben bei „Klassisch“. Ein Gerät, auf dem schon ein Stil gewählt ist, behält ihn.
- **Neues Symbol:** Das Logo „Düse druckt die Insel“ ersetzt das alte Symbol für alle Stile: Browser-Reiter, Startbildschirm (auch als rundes Android-Symbol), Apple-Symbol, Seitenleiste, Anmeldeseite, Windows-Programm und Home-Assistant-Add-on. Die Schrift, Namen und Adressen bleiben unverändert, auch die gedruckten QR-Codes.
- **Geprüft:** Einheitstests für Stil-Liste, Standard je Installation und Gerät, Schalter und Kontraste. Sichtprüfung in Edge headless bei 375 und 1280 px. Nicht geprüft: echte Geräte (Handy, Tablet, installierte PWA, Windows-Taskleiste), die Wirkung von „Durchscheinend“ auf schwachen Tablets.

## 08.12.2026 (6) – Weitere Fehler behoben

- **Update/Installation:** Ein liegen gebliebener Rest eines abgebrochenen Updates lässt den Dienst nicht mehr gestoppt zurück, wenn die Vorprobe der neuen Fassung scheitert. Bricht das Skript nach dem Austausch ab (zum Beispiel bei Samba), startet und prüft es die neue Fassung wie sonst und rollt zurück, wenn sie nicht läuft. `PORT` in Anführungszeichen und `HOST=::1` in der Einstellungsdatei unter `/etc/default/` lösen keinen falschen Rückroll mehr aus. Läuft nach einem Rückroll auch die bisherige Fassung nicht, nennt die Meldung die Befehle, mit denen sich die Datenbank von Hand zurückspielen lässt (die App-Oberfläche steht dann nicht zur Verfügung). Nur mit Attrappen unter Git Bash geprüft, nicht auf einem echten Debian mit systemd.
- **Gast-Pforte:** Löscht ein Gast sein Konto in der Pforte, bleibt die App nicht mehr hängen (ein falscher Aufruf in `server.js`). Die App löscht beim Abgleich keine Konto-Kapseln mehr und meldet stattdessen, wenn die Pforte neu oder leer wirkt. Selbstgelöschte Gäste: Die App ersetzt nur noch ganze Felder und Zeilen durch „gelöschter Gast“, löscht keine Wünsche, Dateien oder Nachrichten hart und macht das höchstens dreimal je Stunde. Eine Pforte kann die App nicht mehr mit tausenden Ereignissen fluten. Die Anmeldesperre gilt je Name und Adresse, fremde Fehlversuche sperren den Gast nicht mehr. Dazu kleinere Punkte: Zeiger nach einer älteren Pforten-Datenbank, Namen mit Unicode-Zeichen, IPv6-Kürzung, volle Platte, beschädigte Kapseldatei, mehrere Seiten je Abholung, Uhrabweichung wird gemeldet, `loesch_tage` mindestens 1. Die Anleitung sagt jetzt ehrlich, dass die App die Fristen der Pforte noch nicht sendet. Nur mit Attrappen und Testprozessen geprüft, nicht an einem echten Gerät.
- **Sonstiges:**
  - Druckermeldungen (HMS) lassen sich mit einem ✕ ausblenden, auf der Drucker- und der AMS-Seite. Das gilt je Drucker und Meldungscode und wird im Browser des Geräts gemerkt. Kommt die Meldung später neu, erscheint sie wieder. Der Schalter heißt *Druckermeldungen ausblenden* (Einstellungen › Funktionen, ab Werk an). Nur mit Testdaten geprüft, nicht an einem echten Drucker.
  - Der Netzscan der Strom-Seite fragt nur noch private Adressen an den Anschlüssen 80 und 8080 ab, höchstens 16 Adressen und 6 Scans je Minute. Jeder Scan und jede Abweisung steht im Protokoll (Bereich „Netzscan“). Nur gegen eine Attrappe geprüft.
  - Dateien mit reservierten Windows-Namen (`CON`, `AUX`, `NUL`, `COM1`, `LPT1` …, auch mit Endung) bekommen beim Hochladen einen Unterstrich vorne.
  - Texterkennung: höchstens 5 Aufträge in der Warteschlange, Bilder über 12 Megapixel werden abgelehnt. Nur mit Attrappe geprüft, Tesseract war nicht installiert.
  - Waage-Seite: Der Haken „Rest sofort übernehmen“ hat die Erklärung jetzt wie die anderen Haken unter dem Text, auch auf dem Handy.

## 08.12.2026 (5) – Weitere Fehler behoben

- **Update:** Die neue Fassung muss 30 Sekunden im Dauerbetrieb laufen. Bei gleicher Fassung bleibt die vorige erhalten. Bricht das Update ab, rollt es zurück und hebt die verworfene Fassung samt Protokoll auf. Das Windows-Setup ist gegen einen halb kopierten Ordner geschützt (an Windows noch nicht geprüft).
- **Sicherung:** Klartext-Pakete lassen sich bei aktiver Verschlüsselung nur nach Warnung und Bestätigung zurückspielen. „Alles zurücksetzen“ schaltet die Verschlüsselung nicht mehr still ab. Der Stand vor dem Update wird mitverschlüsselt.
- **Waage:** Neuer Schalter „Eigener Schlüssel für den Chip-Leser“, Grenzen gegen unplausible Messungen, Anfragegrenze je Schlüssel (nur mit Attrappe geprüft).
- **Bedienung:** Texte im Assistenten und in den Einstellungen verständlicher, Creality K2 über „Klipper (Moonraker)“ beschriftet, „Container“ heißt „Rechner der App“.
- **Doku:** HTTPS-Anleitung für die Gast-Pforte, Vorlage für das Verzeichnis der Verarbeitungstätigkeiten, Entwicklerdoku richtiggestellt (Pforte, Typprüfung), Schlüssel der Pforte stehen in `.gitignore`.
- **Gast-Pforte:** Die App spricht mit der Pforte immer über https (http nur auf demselben Gerät). Abgelaufene Konten und Einladungen werden nach 30 Tagen gelöscht, IP-Einträge nach 7 Tagen, beides einstellbar. Löscht ein Gast sein Konto, wird sein Name in Wünschen und Notizen zu „gelöschter Gast“. Der Schlüssel der Kapseln kann an einem anderen Ort liegen. Noch nicht an einem echten Gerät geprüft.

## 08.12.2026 (4) – Fehler behoben, Lizenz MIT

- **Lizenz:** Die App steht jetzt unter der MIT-Lizenz ohne Zusatz. Nutzen, ändern und weitergeben ist erlaubt, auch gewerblich.
- **Updates rollen zurück:** Startet eine neue Fassung nicht, holt das Update unter Linux und Windows die alte Fassung zurück. Unter Linux geht das auch von Hand mit `--zurueck`.
- **Wünsche:** Aus einem angenommenen Wunsch führt ein direkter Weg zum Projekt, und ein angenommener Wunsch lässt sich mit Rückfrage zurückziehen.
- **Sicherungen:** Die Verschlüsselung lässt sich nur mit Passwort oder Wiederherstellungscode abschalten. Ein verschlüsselter Stand vor dem Zurückspielen lässt sich wieder einspielen.
- **Sicherheit:** Textfelder haben Längengrenzen, zu große Uploads beenden die Verbindung sauber, und die Diagnose schwärzt mehr.
- **Bedienung:** Viele kleine Stolpersteine aus dem Test mit Neulingen sind weg, zum Beispiel ein leeres Lager ohne Anleitung oder Chipleisten, die über den Rand laufen.
- **Waage Stufe 2 (ab Werk aus):** Unter *Einstellungen › Waage* gibt es zwei neue Schalter. Mit ihnen bucht die Waage eine Messung selbst, zeigt die zuletzt gewogenen Rollen zur Auswahl, schlägt eine Leerspule vor und nennt den letzten Stand der Rolle. Mit „Lager-Wiegen“ fragt die App beim Zurücklegen ins Lager, ob die Rolle gewogen werden soll, und bucht das Gewicht, sobald die richtige Rolle auf der Waage liegt. Die Firmware der Waage kennt die neuen Wege noch nicht.
- **Gast-Pforte (noch im Aufbau, ab Werk aus):** strengere Anmeldung, Bremse je Einladung, und das Handbuch beschreibt sie jetzt.

## 08.12.2026 (3) – Termine, verschlüsselte Sicherungen, Aufräumen

- **Termine und Fortschritt:** Gäste können sich bei einem Wunsch einen Termin wünschen. Beim Annehmen prüft die App, ob bis dahin Platz ist, und übernimmt den Termin als Vorschlag ins Projekt. „Fertig bis“ lässt sich direkt am Wunsch setzen, und Gäste sehen den Stand „In Bearbeitung“.
- **Tafel nur mit ausgewählten Projekten:** Projekte aus Wünschen stehen von selbst auf der Tafel, eigene Kosten-Projekte wie eine Kalibrierung nicht. Ausnahme: Bei der Nutzungsart „Ich verkaufe“ stehen auch Projekte ohne eigene Wahl auf der Tafel. Steuern lässt sich das mit dem Haken „Auf der Tafel zeigen“ im Projekt.
- **Sicherungen verschlüsselt:** Sicherungen lassen sich mit einem Passwort verschlüsseln. Die Einrichtung fragt danach, der Schritt lässt sich überspringen. Dazu gibt es einen Wiederherstellungscode zum Ausdrucken. Die Nachtsicherung nimmt nur neue oder geänderte Belege mit und braucht weniger Platz.
- **Aufräumen mit Auswahl:** Unter *Einstellungen › Speicherplatz* gibt es je Art eine Liste mit Häkchen und dem Filter „älter als …“. Vor dem Löschen fragt die App nach.
- **Drucker:** Raise3D Pro2 kann angebunden werden, die App liest dort nur. Die AMS-Grafik zeichnet die Wege ohne Kreuzungen. „Problem melden“ öffnet ein vorausgefülltes Formular, und die Diagnose gibt es für alle Druckertypen.
- **Sicherheit:** „Direkt an den Drucker senden“ ist ab Werk aus. Die Grenzen der Druckersteuerung sind strenger, und ein Haftungshinweis steht in der Hilfe.
- **Windows:** Den Installationsordner wählst du bei der Installation selbst. Die App meldet, wenn es ein Update gibt.

## 03.12.2026 (2) – Code-Bereinigung und Fehlerbehebungen

Seit der Startversion haben wir die App in mehreren Prüfrunden durchgesehen, viele Fehler behoben, Schwachstellen geschlossen und den Code aufgeräumt. Das Wichtigste:

- **Sicherungen zuverlässiger:** Vor dem Zurückspielen prüft die App die Sicherung und verlangt genug Platz. Zwei Zurückspiel-Vorgänge gleichzeitig sind gesperrt. Bei vollem Speicher räumt die App zuerst Zwischendateien und ältere Stände ab; die neuesten Sicherungen und eine gerade benutzte bleiben. Ein Update hält die App vorher an und kann bei einem Fehler auf die alte Fassung zurück.
- **Beträge und Zahlen:** Geldfelder verstehen überall „1.234,50“ gleich; Unlesbares wird abgelehnt statt still als 0 gespeichert. Mengen, Gewichte, Druckzeiten und Einstellungen haben sinnvolle Grenzen.
- **Kein Doppeltbuchen:** Ein Doppelklick beim Druck erfassen oder im Wareneingang bucht nicht mehr zweimal.
- **Rechnungen und Mahnungen:** Gutschrift, Storno und Mahnungen rechnen richtig; Rechnungen, Zahlungen und Mahnungen bleiben beim Zurückspielen und nach Fristen erhalten.
- **Gäste und Druckwünsche:** bis zu vier Farben je Wunsch (abschaltbar), klarere Schritte am Handy, eigenes Konto selbst löschen, Datenschutzhinweis.
- **Sicherheit und Datenschutz:** Gäste und „Nur ansehen“ sehen keine Drucker-Adressen, Seriennummern oder Geräte-Kennungen mehr; präparierte Dateien, riesige Uploads oder Pakete legen die App nicht mehr lahm; Passwörter erscheinen nicht mehr im Update-Protokoll.
- **Bedienung:** Auswertungen mit Schnellwahl für den Monat, Lager mit Farbsuche, Drucker-Ansicht am PC zweispaltig, verständlichere Meldungen.
- Unter der Haube: doppelter Code zusammengefasst, große Dateien aufgeteilt, schnellere und strengere Tests.

## 28.11.2026 (1) – Startversion für Tester

- **Erste Version zum Testen:** Lager, Drucker und AMS, Warteschlange, Einkauf, Kosten und Druckwünsche von Freunden. Alles läuft bei dir zu Hause, ohne Cloud-Konto.
- **Anleitungen in der App:** Unter *Mehr › Handbuch & PDFs* liegen die Vorstellung, die Installation und Einrichtung und das Handbuch.
- **Rückmeldungen:** Fehler und Wünsche bitte als Issue im GitHub-Projekt melden. Nenne dabei Gerät (PC, Tablet, Handy), Browser und was du gerade gemacht hast. Macht ein Drucker Ärger, hilft „🩺 Diagnose aufzeichnen“ in seiner Karte unter *Einstellungen › Drucker & AMS*; Zugangsdaten, Seriennummern und Adressen werden darin unkenntlich gemacht.
- Funktionen, die du nicht brauchst, schaltest du unter *Einstellungen › Funktionen* ab.
