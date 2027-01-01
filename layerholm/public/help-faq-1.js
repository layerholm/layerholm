/* Frequently asked questions of the help, part 1 (first steps to maintenance). Appends the questions to HELP_DATA.faq (help-data.js, loaded earlier).
   Use plain HTML only; the questions also appear in the FAQ chapter of the PDF manual. */
// Prefix: help – global names in this file start with help… or HELP_… (tools/global-names.mjs checks this)
HELP_DATA.faq.push(
  // group, question, answer, search words, link
    ['Erste Schritte', 'Muss ich für jeden Druck etwas in der App machen?',
      'Nein. Ist der Drucker verbunden, holt die App die Druckdatei beim Start, bucht das Filament von den richtigen Rollen ab und ergänzt am Ende Zeit, Strom ' +
        'und Bild. Du bewertest den Druck nur noch (Gut, Mängel, Fehldruck), auf Wunsch per Telegram-Knopf.', 'automatisch buchen', '#printer'],
    ['Erste Schritte', 'Zeigt mir die App, wo alles ist?',
      'Ja. Tippe oben auf <b>?</b> oder auf <b>Mehr › Hilfe</b> und dann auf <b>Tour starten</b>. Die Tour führt dich Schritt für Schritt über die wichtigsten Seiten. '
        + 'Sie ändert nichts, und du beendest sie jederzeit mit <b>Beenden</b> oder der Taste Esc.', 'tour rundgang führung einführung zeigen anfang erklärung'],
    ['Erste Schritte', 'Komma oder Punkt: Wie tippe ich Zahlen ein?',
      'Nachkommastellen schreibst du mit Komma, z. B. „1,5“. Ein Punkt vor drei Ziffern zählt je nach Feld verschieden: „1.500“ heißt bei Gramm, Euro, Watt, ' +
        'Wartungsintervall und Lebensdauer des Druckers eintausendfünfhundert, bei Arbeitszeit und Prozent anderthalb. ' +
        'Kann die App eine Eingabe nicht lesen oder liegt sie außerhalb der Grenzen, ' +
        'nennt sie das Feld und speichert nichts.', 'zahl zahlen komma punkt tausender dezimal 1.500 eingabe fehler gramm euro stunden prozent'],
    ['Erste Schritte', 'Wie stelle ich die Ansicht für Handy, Tablet oder PC ein?',
      `Beim ersten Öffnen auf einem Gerät fragt die App, was es ist, und schlägt nach Bildschirmgröße etwas vor. <b>PC</b>: Menü links mit allen Bereichen, Inhalt
        auf einer breiten Fläche. <b>Tablet</b>: schmale Leiste links, mehr Platz für Listen. <b>Handy</b>: Leiste unten. Jedes Gerät merkt sich seine eigene Wahl;
        ändern unter <b>Einstellungen › Darstellung › Ansicht für dieses Gerät</b>. Wird das Fenster sehr schmal, zeigt die App die Handy-Leiste.`,
            'ansicht handy tablet pc laptop menü links seitenleiste breit bildschirm auflösung', '#settings?g=display&f=device-view'],
    ['Erste Schritte', 'Kann ich die App erst mal mit Beispieldaten ausprobieren?',
      `Ja. Tippe im Einrichtungsassistenten oder auf der noch leeren Lagerseite auf <b>Beispieldaten laden</b>. Später geht das unter <b>Einstellungen
        › Datensicherung &amp; Export › Beispieldaten &amp; Zurücksetzen</b>. Die App legt erfundene Daten an, passend zu deiner
        Nutzungsart: Beispieldrucker, Rollen, Drucke, Projekte, Warteschlange, Lager, je nachdem auch Wünsche, Kunden und Rechnungen (Nummer BEISPIEL-…).
        Die Beispieldrucker starten nichts, die App verschickt nichts von selbst. Hast du schon eigene Einträge, fragt sie vorher nach.
        <b>Beispieldaten entfernen</b> löscht genau diese Einträge und stellt die dabei gesetzten Einstellungen zurück. Was du selbst angelegt hast,
        bleibt. Wer neu anfangen will: <b>Alles zurücksetzen</b> löscht alle Daten, auch API-Schlüssel, Webhooks und verbundene Assistenten
        (Konten, Drucker und Bibliothek bleiben, Einstellungen wahlweise); vorher
        legt die App automatisch eine Sicherung an. Du handelst auf eigene Verantwortung: Rechnungen musst du in der Regel 8 Jahre aufbewahren, lade die Sicherung
        also herunter. Mit dem Haken <b>Werkszustand</b> (Admin-Passwort und zusätzlich <b>KONTEN LÖSCHEN</b> eintippen) sind auch alle Konten, Drucker und
        Einstellungen weg; danach startet die Einrichtung wie frisch installiert.`,
                    'beispieldaten demo ausprobieren testen zurücksetzen reset neu anfangen löschen werkszustand konten', '#settings?g=backup&f=demo-settings'],
    ['Erste Schritte', 'Findet die App meinen Drucker im Netz?',
      `Ja, mit <b>Im Netz suchen</b> (Einrichtungsassistent oder Einstellungen › Drucker & Mehrfarb-Einheiten): Bambu-Lab-Drucker erkennt die App an ihren Ankündigungen; Klipper
        (Moonraker/Mainsail/Fluidd), OctoPrint, PrusaLink und Creality K1/K2 findet sie, indem sie einmal alle Adressen im eigenen Heimnetz anfragt; nur
        lesend, nur auf Knopfdruck. Läuft die App in Docker, sieht sie oft nur ihr eigenes Netz: dann unter „Anderes Heimnetz durchsuchen“ z. B.
        <i>192.168.178.0/24</i> eingeben. Meldet dein Router oder ein Sicherheitsprogramm danach einen „Portscan“, war das diese Suche und ist harmlos. Die Netzsuche lässt
        sich unter Einstellungen › Funktionen abschalten.`, 'drucker suchen finden netz scan portscan firewall klipper octoprint prusa creality bambu ip',
          '#settings?g=printer&f=printer-find'],
    ['Erste Schritte', 'Kann die App Drucke starten oder abbrechen?',
      `Von sich aus nicht. Sie liest mit. Gestartet, pausiert und abgebrochen wird normalerweise über Bambu Studio, Bambu Handy, PrusaSlicer, Mainsail/Fluidd,
        OctoPrint, PrusaLink, Prusa Connect oder das Display des Druckers. Wer möchte, schaltet unter
        <b>Einstellungen › Funktionen</b> die <b>Live-Steuerung</b> (Pause, Fortsetzen, Abbrechen, Heizen) und zum Senden
        <b>Datei an Bambu senden und starten</b> oder <b>Datei direkt an Klipper, OctoPrint, PrusaLink senden</b> ein, alles <b>auf eigene Gefahr</b>.`,
            'steuern starten abbrechen live-steuerung senden', '#settings?g=features&f=f_live_control'],
    ['Erste Schritte', 'Wie bekomme ich die App aufs Handy?',
      `Am einfachsten mit dem <b>QR-Code</b>: Der Einrichtungs-Assistent zeigt ihn beim ersten Start; mit der Handy-Kamera scannen. Oder
        <code>http://layerholm.local:3000</code> bzw. die IP-Adresse mit <code>:3000</code> im Handy-Browser öffnen. Dann <i>Zum Startbildschirm hinzufügen</i> (Android: Menü
        ⋮ › App installieren, iPhone: Teilen-Symbol). Danach startet Layerholm wie eine normale App. Das Handy muss im selben WLAN sein.`,
            'installieren pwa homescreen qr code local adresse', ''],
    ['Erste Schritte', 'Ich brauche nur das Filamentlager. Geht das?',
      'Ja. Unter <b>Einstellungen › Funktionen</b> alles abschalten, was du nicht brauchst. Es verschwindet aus den Menüs, die Daten bleiben erhalten. ' +
      'Kleinere Schalter findest du unter ihrem Hauptschalter: Tippe auf die Zeile <b>Unterpunkte</b> oder nutze die Suche.',
        'funktionen abschalten einfach', '#settings?g=features&f=feat-q'],
    ['Erste Schritte', 'Was dürfen die verschiedenen Benutzer?',
      `<b>Admin</b> alles; <b>Werkstatt</b> Lager, Drucke, Einkauf und Ware einbuchen, aber keine Einstellungen und keine E-Mail-Adressen von Kunden
        (die trägt ein Admin ein); <b>Nur ansehen</b> sieht Lager, Drucker und Drucke und
        ändert nichts; Kunden, Rechnungen, Verkaufspreise, Kalkulation und Bankangaben bleiben verborgen, ebenso Drucker-Adressen, Seriennummern, Kamera-Adressen und Namen
        („für wen“, „verliehen an“) und was du für Einkäufe und Ausgaben bezahlt hast. Material- und Druckkosten sind sichtbar.
        Ein Admin kann je Konto unter <b>Rechte je Bereich</b> einzelne Bereiche erlauben oder sperren.`,
          'rechte rolle kundendaten nur ansehen adresse seriennummer namen verborgen', '#settings?g=account&f=usr-add'],
    ['Sicherheit & Daten', 'Ich drucke für Kunden und lasse sie in den Gast-Zugang: was brauche ich?',
      `Schalte unter <i>Einstellungen › Drucken für andere</i> <b>Gäste sind auch Kunden (geschäftlich)</b> ein. Dann
        brauchst du ein <b>Impressum</b> und eine <b>Datenschutzerklärung</b>:
        Beide Felder sind mit einem Beispiel vorbefüllt. Ersetze alles in [eckigen Klammern] und lösche die Beispielzeile. Solange Platzhalter drinstehen, warnt die App.
        Der Gast-Zugang zeigt beide Texte öffentlich unter den Adressen <code>/imprint</code> und
        <code>/privacy-statement</code>, mit Links unter der Anmeldung. Schaltest du den Schalter aus,
        verschwinden beide Seiten. Das Beispiel ist keine Rechtsberatung: Lass den Text prüfen, bevor du ihn nutzt. Wer
        den Gast-Zugang betreibt, ist selbst verantwortlich, nicht der Autor.
        Bei Zugang von außen sehen der Reverse-Proxy, der DynDNS-Anbieter und die Zertifizierungsstelle (z. B. Let's Encrypt) Daten;
          der Datenschutzhinweis des Gast-Zugangs nennt das.`,
      'kunden geschäftlich impressum datenschutzerklärung gäste pforte verantwortlich beispiel platzhalter', '#settings?g=others&f=legal-customers'],
    ['Sicherheit & Daten', 'Ein Kunde verlangt Auskunft über die gespeicherten Daten oder die Löschung. Was tun?',
      `In der Kundenkarte (nur Admin) unter <b>Datenschutz (DSGVO)</b>: <b>Auskunft herunterladen</b> gibt die Daten, die beim Kunden und in seinen Projekten stehen (Stammdaten,
        Projekte, Belege mit Empfänger, Zahlungen, Mahnungen, verschickte Mails, Drucke, Warteschlange, Angebotsfotos mit Beschriftung (ohne die Bilder),
        Papierkorb, Unkostenbeiträge, Versandangaben, Buchungsnotizen, Protokollzeilen und wartende Meldungen mit dem Namen), als Datei. Mails und Protokollzeilen nur,
        soweit das Protokoll sie noch enthält. Was du selbst woanders unter dem Namen eingetippt hast, fehlt in der Datei. Such danach unter
        <b>Einstellungen › Drucken für andere › Datenschutz: Namen in Freitexten</b>. <b>Anonymisieren</b> löscht Name,
        Ansprechpartner, Anschrift, E-Mail, Telefon, USt-IdNr., Leitweg-ID und Notiz und schaltet Stand-Links ab. In den Projekten des Kunden leert die App
        Notiz, „für wen“, Beschriftungen der Angebotsfotos und Zahlungsnotizen und ersetzt den Namen im Projektnamen, in Drucken und in der Warteschlange durch „[Kunde]“.
        Rechnungen bleiben unverändert, weil du sie in der Regel 8 Jahre aufbewahren musst. Keine Rechtsberatung.`, 'dsgvo datenschutz auskunft löschen anonymisieren kunde',
            '#customers?f=customer-list'],
    ['Sicherheit & Daten', 'Ein Gast oder jemand, für den ich drucke, will wissen, was ich gespeichert habe, oder will gelöscht werden.',
      `Gäste: Die Auskunft für einen Gast (<i>Mehr › Gäste</i>) nennt je Datenart, ob sie in der App, im Gast-Zugang oder in beiden liegt (Konto,
      Einladung, Wünsche mit Verlauf als Datei).
        Eine Löschliste hält gelöschte Gäste und anonymisierte Kunden auch nach dem Zurückspielen einer älteren Sicherung gelöscht.
        Löschst du den Gast dort, löscht zuerst der Gast-Zugang, dann die App; ist der Gast-Zugang nicht erreichbar, bleibt die Löschung vorgemerkt, und die App holt sie nach.
        Läuft gar kein Gast-Zugang (Funktion aus oder nicht eingerichtet), listet <i>Mehr › Gäste</i> die gespeicherten Gäste trotzdem: <b>Auskunft herunterladen</b> und
        <b>Löschen</b> gehen. Die App löscht dann sofort, der Gast-Zugang folgt, sobald er wieder verbunden ist.
        Die Kopie einer Gastdatei im Druckordner löscht die App mit, wenn ihr Inhalt noch gleich ist und kein anderer Eintrag sie braucht.
        Löschen Gäste ihr Konto selbst, löscht die Werkstatt alles von ihnen: Konto, Sitzungen, alle Wünsche (auch angenommene),
        Dateien, Fotos, Nachrichten, Termine und noch nicht gedruckte Einträge in der Warteschlange. Fertige Drucke
        bleiben in deiner Übersicht ohne Namen und ohne Dateien. Auch Fotos und Zeitraffer gehen weg. Steht der Name auf einer Rechnung, bleibt er dort.
        Ein Zurückspielen einer Sicherung holt gelöschte Gäste nicht zurück.
        Alte Sicherungen enthalten die Daten bis zum Ende ihrer Aufbewahrung (nach den Vorgaben rund 13 Monate, auch auf dem
        NAS). Namen, die du frei eingetippt hast (für wen gedruckt, Namen von Drucken und Projekten, Notizen, Unkosten,
        „verliehen an“): <b>Einstellungen › Drucken für andere › Datenschutz: Namen in Freitexten</b> zeigt die Fundstellen und entfernt den Namen auf Wunsch.
        Dateinamen, Namen von Lagerorten und Geräten, Kunden, Druckwünsche
        und den Papierkorb zeigt die Suche nur an. Rechnungen bleiben unverändert. Keine Rechtsberatung.`, 'dsgvo datenschutz auskunft löschen name freund gast person freitext',
            '#settings?g=others&f=usage-names-q'],
    ['Sicherheit & Daten', 'Kann ich Layerholm aus eigenen Skripten oder Home Assistant steuern?',
      'Ja, mit der Funktion <b>API-Schlüssel und Webhooks</b> (Standard aus). Unter <i>Einstellungen › Datensicherung &amp; Export</i> einen Schlüssel anlegen („lesen“ ' +
        'oder „schreiben“). Die App zeigt ihn einmal. Anfragen an <code>/api/…</code> mit <code>Authorization: Bearer lh_…</code>, nur aus dem Heimnetz; Einstellungen, ' +
          'Konten und Sicherungen gehen damit nie. Schlüssel aus älteren Fassungen, die mit <code>ds_</code> beginnen, gelten weiter. ' +
            '<b>Webhooks</b> schicken jede Meldung (Druck fertig, Filament knapp …) zusätzlich als JSON an eine eigene Adresse, z. B. ' +
            'einen Home-Assistant-Webhook. Sicherheitsmeldungen bekommt jeder Webhook, auch mit eigener Auswahl. ' +
            'Die Adresse darf nicht weiterleiten und keinen Benutzer mit Passwort enthalten (name:passwort@…). ' +
              'Ist die Adresse nicht erreichbar, versucht die App es später noch einmal. Lehnt der Empfänger eine einzelne Meldung ab, ' +
                'verwirft die App sie nach fünf Versuchen und zeigt dir beim Webhook einen Hinweis.',
              'api schlüssel token webhook home assistant node-red automation skript rest', '#settings?g=backup&f=api-settings'],
    ['Sicherheit & Daten', 'Kann ein KI-Assistent wie Claude meinen Bestand abfragen?',
      `Ja, mit der Funktion <b>KI-Assistent-Schnittstelle (MCP)</b> (Standard aus, braucht „API-Schlüssel und Webhooks“). Adresse
        <code>/mcp</code> plus API-Schlüssel; die Anleitung für Claude Code und Claude Desktop steht bei den API-Schlüsseln. Der Assistent kann Lager, Drucker,
        Warteschlange, letzte Drucke und Einkaufszettel lesen; mit Schreib-Schlüssel auch etwas auf den Einkaufszettel setzen. Was er mit den Antworten macht (z. B.
        an eine Cloud-KI schicken), liegt beim Assistenten. Ohne Schlüssel geht es mit <b>Assistenten mit Anmeldung verbinden</b>.`,
            'mcp ki assistent claude chatgpt bestand abfragen', '#settings?g=backup&f=api-settings'],
    ['Drucker & Drucke', 'XRechnung oder ZUGFeRD: was soll ich nehmen?',
      `Beides sind gültige E-Rechnungen nach EN 16931. <b>XRechnung</b> ist eine reine XML-Datei; Pflicht bei Behörden, viele Firmen wollen genau die.
        <b>ZUGFeRD</b> ist ein PDF, das man normal lesen kann, mit derselben Rechnung als XML darin, praktisch für Firmen und Privatkunden. Im Beleg gibt
        es beide Knöpfe (und „nur PDF“), beim Mailen wählst du den Anhang. Das Standardformat stellst du unter <i>Einstellungen › Rechnungen &amp; Angebote</i> ein.
        Für ZUGFeRD braucht es Steuernummer oder USt-IdNr. und die Anschrift des Kunden, auch bei kleinen Beträgen.`,
              'zugferd xrechnung e-rechnung pdf xml factur-x en16931 format', '#invoices?f=ledger-book'],
    ['Drucker & Drucke', 'Kann ich Etiketten direkt an meinen Etikettendrucker schicken?',
      `Ja, mit der Funktion <b>Etikettendrucker im Netzwerk</b>: <b>Brother QL</b> (z. B. QL-820NWB, QL-1110NWB mit DK-Rollen) und
        <b>Zebra</b> bzw. Drucker mit ZPL (TSC, Godex …). Unter <i>Einstellungen › Lager › Etikettendrucker</i> Adresse, Modell und Etikettenrolle eintragen und ein
        <b>Testetikett</b> drucken: Rahmen, Diagonale und das Quadrat oben links zeigen, ob alles richtig sitzt. Danach fragt die App beim Etikettendruck, wohin.
        Dymo, Niimbot und USB-Drucker gehen weiter über den normalen Druckdialog. Wähl dafür auf der Druckseite dein Papier (z. B. 50 × 30 oder 54 × 17 mm)
        und im Druckdialog dieselbe Größe. ${TERMS_UNCHECKED}`, 'etikettendrucker brother ql zebra zpl dymo niimbot etikett drucken',
          '#settings?g=stock&f=lp-settings'],
    ['Drucker & Drucke', 'Kann ich Rechnungen per E-Mail verschicken?',
      `Ja, mit der Funktion <b>E-Mail</b> (Standard aus). Erst unter
        <i>Einstellungen › Meldungen & Verbindungen › Benachrichtigungen & E-Mail › E-Mail-Versand</i>
        den Mailserver deines Anbieters eintragen (SMTP, Port 587 STARTTLS oder 465 SSL) und eine Test-Mail schicken.
        Scheitert das, bleibt der Fehler samt Hinweis unter den Knöpfen stehen, mit „Kopieren“.
        Zeigt der Mailserver ein Zertifikat, dem die App nicht traut (typisch beim Standardzertifikat eines NAS), trag den Namen ein,
        auf den es ausgestellt ist, oder nimm ein gültiges Zertifikat. Im Heimnetz geht auch <b>Anheften</b>: Unter dem Fehler zeigt die App
        Aussteller, Name, Ablaufdatum und Fingerabdruck des Zertifikats. Vergleiche den Fingerabdruck mit dem auf deinem NAS
        (DSM › Sicherheit › Zertifikat) und tippe auf <b>Diesem Zertifikat vertrauen</b>. Die App merkt sich dann genau dieses Zertifikat und
        testet gleich noch einmal. Zeigt der Mailserver später ein anderes, bricht die App ab und sendet nichts; hast du es selbst getauscht,
        tippe unter dem Formular auf <b>Vergessen</b> und vertraue neu. Ändert sich Mailserver oder Port, fällt das angeheftete Zertifikat weg.
        Dann im Beleg
        <b>Per E-Mail</b> bzw. im Projekt <b>Angebot per E-Mail</b>: Empfänger ist die E-Mail des Kunden, den Text schreibst du selbst.
        Der Beleg steht in der Mail; den <b>Anhang</b> wählst du im Versandfenster: bei Rechnung, Storno und Gutschrift
        <b>XRechnung</b>, <b>ZUGFeRD</b> (PDF mit XML), <b>nur PDF</b> oder <b>kein Anhang</b>, beim Angebot das PDF oder keinen.
        Meldungen kannst du ebenfalls per E-Mail bekommen: unter <i>Einstellungen › Benachrichtigungen & E-Mail</i> als eigener Weg oder
        mit dem Häkchen <b>Meldungen zusätzlich per E-Mail</b> neben ntfy oder Telegram. Ist dein Mailserver schon eingerichtet, genügt dort ein Tipp auf
        <b>Auch per E-Mail schicken</b>. Geht eine Mail nicht raus, steht der Grund an derselben Stelle.`,
      'email mail rechnung verschicken angebot smtp xrechnung versand', '#invoices?f=ledger-book'],
    ['Lager & Rollen', 'Kann ich eigene Felder für Rollen anlegen?',
      `Ja: <i>Einstellungen › Lager › Eigene Felder</i> (Funktion „Eigene Zusatzfelder“). Name, Art (Text, Zahl, Auswahl, Ja/Nein, Datum) und ob für Rollen oder
        Sorten. Die Felder erscheinen im Rollen-Formular bzw. im Steckbrief, in der Lager-Liste und auf der Rollen-Karte, und die Lager-Suche findet ihre Werte.`,
          'eigene felder zusatzfelder benutzerdefiniert spalte', '#settings?g=stock&f=xf-set'],
    ['Lager & Rollen', 'Welche Filament-Chips kann die App lesen?',
      `Mit dem Handy (Chrome auf Android, HTTPS): <b>OpenPrintTag</b> (Prusa) und <b>OpenSpool</b>; beides lässt sich auch auf eigene NFC-Aufkleber schreiben (in
        der Rolle › NFC). Mit dem ESP32-Leser zusätzlich <b>TigerTag</b>. Bambu-Chips liest der Drucker selbst. <b>Creality CFS</b> nicht: diese Chips sind
        verschlüsselt.`,
          'chip nfc rfid openspool openprinttag tigertag creality cfs', '#stock'],
    ['Sicherheit & Daten', 'Kann ich die Werte in Grafana anzeigen?',
      `Ja, mit der Funktion <b>Messwerte für Grafana / Prometheus</b> (Standard aus). Unter <i>Einstellungen › Datensicherung &amp;
        Export</i> einen Schlüssel erzeugen. Die App zeigt ihn einmal und gleich ein Beispiel für
        <code>prometheus.yml</code>. Prometheus holt dann <code>/metrics</code>: Rollen je Zustand, Filament je Material, Drucke, Druckzeit, Kosten, Drucker
        verbunden/druckt, Fortschritt, Temperaturen. Nur lesen, nur aus dem Heimnetz.`,
            'grafana prometheus metrics messwerte dashboard monitoring', '#settings?g=backup&f=metrics-settings'],
    ['Sicherheit & Daten', 'Welche Daten gehen an eine Cloud-KI?',
      `Nur wenn du unter Einstellungen › KI einen Cloud-Anbieter (Claude, OpenAI …) wählst; mit Ollama bleibt alles im Haus.
        Die App schwärzt <b>Bestellmails</b> vorher: Name, Anschrift, E-Mail (nur die Shop-Domain bleibt), Telefon und IBAN.
        <b>Kaufbelege</b> (nur wenn die Regeln nichts finden): ebenso geschwärzt, Fotos ohne erkannten Text gehen nicht hinaus, außer du schaltest
        unter Kaufbeleg › Automatisch auslesen „ungeschwärzt“ ein.
        <b>Etikett-Foto</b>: nur das Foto des Spulen-Etiketts. <b>Preisprüfung</b>: nur der Text der öffentlichen Shop-Seite.
        <b>Telegram-Fragen</b>: deine Frage plus Bestand, Lagerorte, Drucker, Einkaufszettel mit Preisen und die Ausgaben des laufenden Monats; keine Kunden- oder
        Rechnungsdaten. Der API-Schlüssel liegt in der Datenbank der App, die App zeigt ihn nie wieder an.`,
              'ki cloud datenschutz schwärzen anonym claude openai daten privat', '#settings?g=ki'],
    ['Drucker & Drucke', 'Ist die XRechnung gültig?',
      'Ja, laut dem amtlichen Prüfprogramm der KoSIT (XRechnung 3.0.2, geprüft am 25.12.2026 mit erfundenen Belegen): Rechnung mit 19 und 7 %, ' +
        'vorab bezahlte Rechnung, Storno, Gutschrift, Kleinunternehmer-Rechnung sowie steuerfreie Lieferungen in die EU und ins Nicht-EU-Ausland. ' +
        'Ob das Portal deines Kunden sie annimmt, ist nicht getestet. Für eine XRechnung braucht der Kunde eine Anschrift; Behörden geben ' +
          'zusätzlich ihre Leitweg-ID vor (Kundenkarte).', 'xrechnung e-rechnung kosit validator gültig prüfung', '#invoices?f=ledger-book'],
    ['Erste Schritte', 'Geht das auch mit Druckern anderer Hersteller?',
      `Ja. Unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> wählst du je Drucker den <b>Typ / die Schnittstelle</b>: <b>Bambu Lab</b> (LAN), <b>Klipper
      über Moonraker</b> (Voron, Sovol,
        Creality K1 mit Klipper …; Port 7125, API-Key nur falls verlangt),
        <b>OctoPrint</b> (API-Key aus <i>Einstellungen › Application Keys</i>) oder <b>PrusaLink</b> (MK4, XL, MINI, CORE One; Benutzer und Passwort vom
        Drucker-Display). Die App zeigt dann Status, Fortschritt, Restzeit und Temperaturen live, holt beim Start die Druckdatei und liest daraus Druckzeit und
        Filament (Gramm/Meter, Material, Farbe); PrusaSlicer, OrcaSlicer, SuperSlicer und Cura werden erkannt, auch binärer G-Code (.bgcode). Damit bucht die App einen Druck
        wie bei Bambu <b>automatisch</b>. Ohne Mehrfarb-Einheit gibt es je Drucker ein Fach <b>„Spule am Drucker“</b> (nicht beim Snapmaker U1, dort hat jeder Druckkopf
        seinen Halter):
        Dort die Rolle einlegen, die gerade auf dem Drucker
        hängt, dann bucht die App von genau dieser Rolle. Die App steuert nichts, sie liest nur mit. Bei OctoPrint müssen Druckdateien in OctoPrint liegen (nicht
        nur auf der SD-Karte des Druckers), sonst fehlt der Verbrauch und du erfasst den Druck unter <i>Drucker › Druck erfassen</i> von Hand.<br>
        Nur lesen kann die App außerdem <b>Raise3D Pro2</b> sowie, als Beta, <b>Elegoo Centauri Carbon</b> und <b>Flashforge AD5M, AD5M Pro, AD5X</b>.
        Diese Anbindungen sind ab Werk aus und an keinem echten Gerät geprüft.`,
                      'prusa prusalink mk4 xl mini core creality klipper moonraker mainsail fluidd voron octoprint octopi elegoo flashforge raise3d ' +
                        'anycubic sovol andere hersteller ' +
                        'schnittstelle api key spule am drucker gcode bgcode', '#settings?g=printer&f=prn-add'],
    ['Erste Schritte', 'Mein Drucker wird nicht richtig angezeigt. Wie helfe ich dem Entwickler?',
      `Mit <b>Diagnose aufzeichnen</b> in der Druckerkarte unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> (nur Admins, Funktion „Diagnose-Aufzeichnung für
        Drucker“). Die App zeichnet 1, 2 oder 5 Minuten lang auf (wählbar, Vorgabe 1 Minute), was der Drucker ihr ohnehin schickt.
        Sie hört nur mit, sendet keine Befehle und fragt nichts zusätzlich
        ab. Am meisten ist während eines Drucks zu sehen. Der Drucker muss dafür verbunden sein. Vor der Vorschau ersetzt die App Seriennummern, Zugangscodes, API-Keys,
        Passwörter, IP- und MAC-Adressen, WLAN-, Geräte- und Benutzernamen, E-Mail-Adressen und die Namen der Druckdateien durch Platzhalter wie
        <i>SERIENNUMMER_1</i>. Schau dir die Vorschau an, lade die Datei mit <b>Herunterladen</b> herunter und schick sie selbst an den Entwickler.
        <b>Neu aufzeichnen</b> fragt vorher nach, solange du sie nicht geladen hast. Die App
        verschickt nichts.`,
            'diagnose aufzeichnen rohdaten fehler melden entwickler creality k2 k1 bambu klipper octoprint prusalink datei json unkenntlich', '#settings?g=printer&f=printer-diag'],

    ['Lager & Rollen', 'Kann ich nach Carbon, matt, Seide oder 2,85 mm filtern?',
      `Ja. Im Lager steht hinter <b>Mehr Filter</b> der Filter <b>Alle Merkmale</b> (Funktion „Material-Merkmale als Filter“). Die App erkennt die Merkmale aus
        Material, Farbe, Hersteller und Notiz: Carbon (CF), Glasfaser (GF), matt, Seide/Silk, schnell (HS/HF), leuchtend, transparent, mehrfarbig, 2,85 mm und
        TPU-Härte wie 95A. Die App zeigt nur Merkmale, die im Lager vorkommen. Fehlt eins, schreib es in die Notiz der Rolle (z. B. „2,85 mm“).`,
            'filter merkmal carbon cf gf matt seide silk 2,85 tpu härte shore', '#stock?f=f-trait'],
    ['Lager & Rollen', 'Ich habe Reste auf eine Rolle umgespult. Wie buche ich das?',
      `Gibt es von einer Sorte mehrere angebrochene Rollen (gleicher Hersteller, Material, Farbe, nicht in einer Mehrfarb-Einheit, Rest bekannt), zeigt das Lager oben
        <b>… zusammenführen?</b>. Dort die Rollen anhaken und <b>Zusammenführen</b>: Die Rolle mit dem meisten Rest bekommt alles, die anderen werden leer (mit
        Notiz). Das zählt nicht als Verbrauch. Danach am besten einmal nachwiegen.`, 'teilrollen zusammenführen umspulen reste rest zusammen', '#stock'],
    ['Lager & Rollen', 'Wie lege ich schnell eine neue Rolle an?',
      `Am schnellsten über <b>Ware einbuchen</b> (bucht gleich mehrere Rollen mit Preis). Einzeln: neue Rolle anlegen und „Aus Filament-Datenbank übernehmen“
        aufklappen, z. B. <i>bambu petg schwarz</i>. Die App füllt Farbe, Gewicht und Leerspule aus.`, 'neu anlegen spoolmandb', '#goods-receipt?f=add-spool'],
    ['Lager & Rollen', 'Warum stimmt der Rest einer Rolle nicht?',
      `Am genauesten ist <b>Wiegen</b>: Rolle mit Spule auf die Waage, Wert eintragen. Stimmt das Leergewicht der Spule nicht, in der Rolle unter
        <b>Bearbeiten › Leerspule (g)</b> den richtigen Wert eintragen. In der Mehrfarb-Einheit kannst du auch „AMS-Wert übernehmen“.`, 'gewicht falsch rest korrigieren ' +
        'leerspule', '#stock'],
    ['Lager & Rollen', 'Ich habe aus Versehen etwas gelöscht.',
      'Direkt nach dem Löschen gibt es für wenige Sekunden <b>Rückgängig</b>. ' +
        'Rollen, Drucke, Projekte und der Einkaufszettel liegen danach 30 Tage im <b>Papierkorb</b> (Mehr › Selten gebraucht › Papierkorb). ' +
        'Dort endgültig löschen kann nur ein Admin. ' +
        'Die Rückfrage vor dem Löschen sagt dir, wenn etwas endgültig weg ist.',
        'löschen wiederherstellen papierkorb undo', '#trash'],
    ['Lager & Rollen', 'Was passiert, wenn zwei Geräte dasselbe bearbeiten?',
      'Beim Speichern schickt die App nur die Felder, die du geändert hast. Hat inzwischen jemand anderes dasselbe Feld geändert, zeigt sie beide Werte und fragt, ' +
        'ob du überschreiben willst.', 'gleichzeitig zwei geräte überschreiben bearbeiten', '#stock'],
    ['Lager & Rollen', 'Wie funktioniert der Mindestbestand?',
      'Im Steckbrief einer Sorte (Rollenkarte › Steckbrief) die Mindestzahl Rollen eintragen. Fällt die Sorte darunter, kommt ein Hinweis im Lager, eine Meldung und ein ' +
        'Eintrag im Bestellvorschlag.', 'mindestbestand nachkaufen', '#stock'],
    ['Einkauf', 'Sorte nicht mehr bestellen: wie geht das?',
      'Unter <b>Einkauf › Bestellvorschlag</b> tippst du an der Sorte auf <b>Nicht mehr bestellen</b>. Deine Rollen bleiben im Lager. Unten im selben Fenster holst du sie ' +
        'mit <b>Wieder vorschlagen</b> zurück. Ist eine Sorte aufgebraucht und hat keinen Mindestbestand, steht sie dort unter „Aufgebraucht, ohne Mindestbestand“, mit ' +
        '<b>+ Einkaufszettel</b> und <b>Nicht mehr bestellen</b>.', 'nicht mehr bestellen aufgebraucht leer nachbestellen abschalten', '#purchase'],
    ['Lager & Rollen', 'Wie drucke ich QR-Deckel und Fach-Etiketten?',
      `Unter <b>Lager › QR-Codes</b> Nummern wählen und die 3MF herunterladen. Du brauchst einen <b>Mehrfarbdrucker</b>, der Weiß und Schwarz in derselben Schicht
        druckt (z. B. Bambu mit AMS, Prusa mit MMU/XL, Creality mit CFS); ein Farbwechsel per Pause reicht nicht. In Bambu Studio oder OrcaSlicer öffnen: Filament 1
        = Weiß (Körper), Filament 2 = Schwarz (Code); andere Slicer: die Teile „Schild“ und „QR-Code“ von Hand den zwei Farben zuordnen. Mit „Mit Aussparung für
        NFC-Aufkleber“ bleibt hinten Platz für einen NFC/RFID-Chip.`, 'qr code deckel etikett drucken 3mf nfc rfid', '#stock?do=caps'],
    ['Lager & Rollen', 'Kann ich einen eigenen Clip hochladen?',
      `Ja: <b>QR-Codes drucken › Fächer › Eigener Clip</b> › <i>Clip hochladen</i> (STL, 3MF oder OBJ in Millimetern). Die App sucht die ebenen Flächen und setzt
        QR-Code und Fachnummer als 0,6 mm tiefe Farbeinlage auf die gewählte Fläche, ohne KI, rein geometrisch. <b>Mindestgröße:</b> eine ebene Fläche von etwa 17 × 17 mm
        für den Code, mit Fachnummer etwa 25 × 25 mm; die genauen Werte stehen im Dialog (sie hängen von der Länge der Adresse ab). Gewölbte Flächen gehen nicht. Im
        Slicer Filament 1 = Clip (weiß), Filament 2 = Code (schwarz).`, 'eigener clip hochladen stl modell halter fläche mindestgröße größe qr aufsetzen', '#stock?do=caps'],
    ['Lager & Rollen', 'Passen die Fach-Etiketten an mein Regal?',
      `Es gibt sechs Arten: die <b>Regal-Klemme</b> (1-01) für das Regal
        <a href="https://makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841"
        target="_blank" rel="noopener noreferrer">„Filament Rack System – Spool &amp; Filament Holder“ (MakerWorld ↗)</a>
        (über eine Strebe oder über zwei Streben nebeneinanderstehender Regale),
        <b>Panda Station</b> (P-1), die <b>Runde Stange</b> (S-1), den <b>Klemm-Clip</b> (C-1) für jede Kante (Dicke 0,8–25 mm und Tiefe einstellbar) und ein
        <b>flaches Schild</b> (K-1) mit Klebeband, Schraublöchern oder Magnet-Mulden. Außerdem lässt sich ein
        <b>eigenes Clip-Modell</b> (E-1) hochladen: die App setzt den Code auf eine ebene Fläche, die mindestens etwa 17 × 17 mm groß sein muss (mit Fachnummer etwa
        25 × 25 mm, genaue Werte zeigt die App).`,
      'regal clip klemme strebe panda kallax ikea etikett fach klemm kante brett kiste magnet schraube eigener clip makerworld', '#stock?do=caps'],
    ['Lager & Rollen', 'Kann ich 3- und 5-kg-Rollen verwalten?',
      `Ja. Beim Anlegen (oder beim Einbuchen) das <b>Rollengewicht</b> eintragen, z. B. 3000 oder 5000; aus Bestellmails übernimmt die App „3 kg“ automatisch. Rest,
        Füllstand und Kosten pro Gramm rechnen damit. Die Leerspule steht je Hersteller
        <b>und Größe</b> unter <b>Einstellungen › Lager › Leerspulen</b> (große Spulen wiegen viel mehr). In ein Fach der Mehrfarb-Einheit passen große Rollen nicht; die
        App fragt nach und
        empfiehlt „Externe Spule“ bzw. „Spule am Drucker“.`,
            '3 kg 5 kg große rolle großspule 3000 5000 rollengewicht', '#stock'],
    ['Lager & Rollen', 'Was bedeuten Neu, Angebrochen und Verbraucht?',
      '<b>Neu</b> = noch verpackt. <b>Angebrochen</b> = in Benutzung (in der Mehrfarb-Einheit oder wieder im Regal). <b>Verbraucht</b> = leer, zählt nicht mehr zum ' +
        'Bestand.', 'status zustand',
        '#stock'],
    ['Lager & Rollen', 'Welche Filament-Hersteller sind getestet?',
      `Bisher im Einsatz und geprüft (Leerspule, Bestellmail, Preisabfrage): <b>Bambu Lab, Sunlu, Filament Unger und Polymaker</b>, einzeln auch SainSmart. Andere
        Hersteller gehen genauso: nur das Gewicht der leeren Spule einmal wiegen und eintragen.`, 'hersteller marke getestet sunlu bambu unger polymaker', '#stock'],
    ['Lager & Rollen', 'Filament-Unger-Rolle ohne Strichcode: was nehme ich?',
      `Die <b>C-Nummer</b> vom Etikett der Spule, z. B. <code>C33/023</code>. Bei der Inventur ins Feld „Nummer eintippen“ schreiben; die App merkt sie sich wie
        einen Strichcode und erkennt neue Nummern mit gleichem Anfang (<code>C33/031</code>) als dieselbe Sorte. Du kannst die Nummer auch fotografieren: Mit der
        Funktion <b>Nummer vom Etikett lesen</b> (Standard an) liest der eigene Server die Nummer per Texterkennung (Tesseract), nichts geht ins Internet. Das gilt nur
        für Nummern im Format „C“, ein bis drei Ziffern, Schrägstrich, drei bis vier Ziffern. Ist Tesseract auf dem Server nicht installiert, bleibt das Eintippen.
        Ist die Nummer neu, fragt die App einmal „Welche Sorte ist das?“.`, 'unger c-nummer strichcode barcode inventur etikett nummer foto texterkennung tesseract ocr',
          '#stocktaking?f=i-scan-bin'],
    ['Lager & Rollen', 'Die Kamera erkennt den Strichcode nicht. Was hilft?',
      `Die App liest Strichcodes auch, wenn das Foto <b>schief</b> ist (Funktion <b>Strichcodes auch schräg lesen</b>, Standard an). Ein Foto ohne Treffer
        braucht dann ein, zwei Sekunden länger, weil die App mehrere Winkel probiert. Hilft das nicht: näher heran, gerade halten, gut beleuchten. Sonst tippst du die
        Nummer ein; ein Handscanner geht am PC ebenfalls (Feld „Nummer eintippen“ bei der Inventur und unter „Unterwegs“ bei „Auspacken“). Eine UPC-A-Nummer mit 12 Ziffern vom
        Handscanner und dieselbe Nummer mit 13 Ziffern von der Kamera zählen als derselbe Code. Auf Android-Handys nutzt die App zuerst die Erkennung des Browsers, falls es
        sie gibt. ${TERMS_UNCHECKED}
        Bei der Inventur wertest du mit <b>Mehrere Fotos auf einmal auswerten</b> viele Rollen in einem Zug aus und bekommst eine Zusammenfassung („7 von 10
        erkannt, nicht erkannt: …“).`,
          'strichcode barcode kamera erkennt nicht schräg schief foto ean upc handscanner inventur mehrere fotos zulauf auspacken', '#stocktaking?f=i-scan-bin'],
    ['Lager & Rollen', 'Wie spiele ich meine Filamentprofile aus dem Slicer ein?',
      `Bambu Studio und OrcaSlicer: <i>Datei › Exportieren › Preset-Paket exportieren</i> (Filament). PrusaSlicer und SuperSlicer: <i>Datei › Export ›
        Config-Bundle exportieren</i> oder die .ini aus dem Benutzerordner. Cura: <i>Einstellungen › Materialien › Exportieren</i> (.xml.fdm_material).
        Die Datei unter <b>Einstellungen › Lager › Filamentprofile aus dem Slicer</b> hochladen; die App erkennt den Slicer. Danach stehen die
        Profile im Steckbrief jeder Sorte zur Auswahl, und <b>Mehr › Sorten & Farben › Filamentprofile</b> zeigt, was gegenüber einem Vergleichsprofil anders ist:
        vorgegeben das Generic-Profil aus Bambu Studio, im Profil oben unter „Vergleichen mit“ auch eines deiner eigenen Profile (gleiches Material zuerst).
        Generic-Werte von OrcaSlicer, PrusaSlicer oder Cura hat die App nicht; für solche Profile ein eigenes zum Vergleich wählen. Die Wahl merkt sich das Gerät je Sorte.`,
      'profil preset import bambu studio orcaslicer prusaslicer superslicer cura ini xml filamentprofil hochladen vergleich vergleichsprofil generic', '#profile?f=pr-assign'],
    ['Lager & Rollen', 'Im Verbrauch steht „noch nichts gedruckt“. Welche Rolle ist gemeint?',
      `Aus dem Steckbrief heraus zeigt der Verbrauch alle Rollen der Farbe. Oben wählst du <b>Alle Rollen</b> oder eine bestimmte Rolle, benannt nach ihrem Platz
        (z. B. „AMS 2 Pro · Fach 2“, „Regal A“) oder Deckel, mit Rest und Kaufdatum. „Rolle öffnen“ springt zu ihrer Rollenkarte.`,
          'verbrauch verlauf steckbrief rolle auswählen nichts gedruckt', '#stock'],

    ['AMS/CFS', 'Wie tausche ich eine Rolle in der Mehrfarb-Einheit?',
      `Im Reiter AMS/CFS die Rolle antippen › <b>Rolle wechseln</b>: neue Rolle wählen, und die App fragt, ob die alte zurück ins Lager kommt oder verbraucht ist. Alternativ
        „Herausnehmen“; dann ist „Danach gleich eine neue Rolle in dieses Fach legen“ schon angehakt.`, 'wechseln tauschen ersetzen', '#ams'],
    ['AMS/CFS', 'Wie lege ich eine Rolle aus dem Lager direkt in die Mehrfarb-Einheit?',
      'Rolle im Lager antippen › <b>In die Mehrfarb-Einheit legen</b> › Drucker, Einheit und Fach wählen. Nach dem Anbrechen bietet die App das gleich an.', 'einlegen ' +
        'slot zuordnen', '#stock'],
    ['AMS/CFS', 'Ein Fach ist rot markiert. Was heißt das?',
      'Drucker und App sind sich über das Fach nicht einig: Es ist leer oder voll, oder das Material ist ein anderes. Prüfen, was drinsteckt, und dann wechseln. ' +
        'Weicht nur der Rest ab, wählst du „App-Wert behalten“ oder „AMS-Wert übernehmen“.', 'rot abweichung falsch', '#ams'],
    ['AMS/CFS', 'Von welcher Rolle zieht die App ab, wenn eine mitten im Druck leer wird?',
      'Wechselt der Drucker selbst auf eine Rolle gleicher Sorte in einem anderen Fach, teilt die App den Verbrauch auf. Reichte der Rest der ersten Rolle nicht oder ' +
        'meldet der Drucker, dass das Filament ausgegangen ist, steht sie danach auf 0. Sonst teilt die App nach dem Druckfortschritt und lässt den Rest stehen. ' +
        'Dafür muss die Ersatzrolle in der App dem Fach zugeordnet sein.', 'ersatzrolle leer automatisch wechsel', '#ams'],
    ['AMS/CFS', 'Zwei gleiche Rollen stecken in zwei Fächern. Welche bucht die App?',
      'Die, aus der der Drucker druckt. Meldet er das Fach erst während des Drucks, bucht die App spätestens am Ende um. Meldet er keines, steht beim Druck ' +
        '„Rolle geraten“: Tippe unter Drucker › Verlauf auf den Druck und wähle die Rolle. Eine selbst gewählte Rolle bleibt. ' +
        'An einem echten Drucker noch nicht geprüft.', 'geraten falsche rolle fach gleich', '#prints'],
    ['AMS/CFS', 'Muss ich Bambu-Rollen zuordnen?',
      'Nur einmal. Steckt die Rolle laut App im richtigen Fach, verknüpft die App den Chip und folgt der Rolle danach automatisch, auch beim Umstecken an einen anderen Drucker.',
        'rfid chip bambu automatisch', '#ams?f=ams-live-box'],
    ['AMS/CFS', 'Wie trockne ich eine neue Rolle im AMS HT vor und lege sie später ins normale AMS um?',
      `Die neue Rolle ins AMS HT legen. Läuft die Rolle im normalen AMS während des Drucks leer und der Drucker wechselt selbst, teilt die App den
        Verbrauch auf. Steckst du sie danach um: im normalen AMS das Fach antippen › <b>Rolle aus AMS HT hierher umlegen</b> (erscheint, sobald dieselbe Sorte in
        einem anderen Fach steckt). Die alte Rolle zurück ins Lager oder <i>Ist verbraucht</i>.`, 'ams ht vortrocknen umlegen umstecken trocknen wechseln', '#ams'],

    ['Drucker & Drucke', 'Der Drucker verbindet sich nicht („lehnt ab“).',
      `<b>Bambu Lab:</b> IP, Seriennummer und LAN-Zugangscode prüfen (Drucker-Display › Einstellungen › Netzwerk). Lehnt er ab, obwohl der Code stimmt,
        schalte am Drucker den <b>LAN-Modus mit Entwicklermodus</b> ein. Dann gehen die Bambu-Cloud und die App Bambu Handy nicht mehr.
        <b>Klipper (Moonraker):</b> Adresse mit Port 7125; verlangt Moonraker einen API-Key, diesen eintragen (oder
        das Heimnetz unter trusted_clients freigeben).
        <b>Bambu</b> mit „verbunden, aber keine Daten“: Die Seriennummer stimmt nicht.
        <b>OctoPrint:</b> API-Key aus <i>Einstellungen › Application Keys</i>. <b>PrusaLink:</b> Benutzer (meist „maker“) und Passwort vom Display. „Abgelehnt“ heißt
        bei OctoPrint und PrusaLink meist: Key bzw. Passwort falsch. Nach einer Ablehnung versucht die App es erst nach einer Stunde wieder; nach dem Korrigieren
        <i>Speichern &amp; verbinden</i> drücken. In jedem Fall im Router eine feste IP für den Drucker vergeben.`, 'verbindung fehler zugangscode lan',
                '#settings?g=printer&f=code'],
    ['Drucker & Drucke', 'Ein Druck wurde nicht automatisch gebucht.',
      `Dann steht er unter <b>Drucker › Druck erfassen</b> bei „Vom Drucker“, und die Karte sagt, warum, z. B. „Für Filament 2 ist keine passende Rolle eingetragen“
        (Knopf <i>Rolle zuordnen</i> führt zu den Fächern), „Rolle nicht eindeutig“, „Druckdatei konnte nicht vom Drucker geholt werden“, „Automatisch buchen
        ist aus“ (Knopf zur Einstellung) oder „Druck lief, als die App nicht lief“. Dort Rollen wählen und buchen, oder darunter bei „Selbst erfassen“ von Hand.
        Eine Rolle in einer anderen Farbe als in der Datei nimmt die App nicht von selbst, außer der Drucker meldet ihr Fach.
        Steht da „nur eine andere Datei mit diesem Namen“ (Bambu), passen Restzeit oder Schichtzahl der Datei nicht zu deinem Druck. Trag dann das Gewicht ein
        oder erfasse den Druck aus der richtigen Datei.
        Die App bucht automatisch nur, solange der Druck läuft. Kommt die Datei erst nach dem Ende, buchst du ihn mit einem Klick.
        Unter Einstellungen › Drucker & Mehrfarb-Einheiten muss „Druckdatei beim Start vom Drucker holen“ an
        sein. Typische Gründe: Druck vom
        USB-Stick (Bambu); bei <b>OctoPrint</b> liegt die Datei auf der SD-Karte des Druckers statt in OctoPrint; <b>PrusaLink</b> gibt die Datei nur heraus,
        solange der Druck läuft; bei Druckern ohne Mehrfarb-Einheit ist im Fach „Spule am Drucker“ keine Rolle eingelegt; fehlen in der Datei die Slicer-Angaben (z. B. manche
        Cura-Profile ohne Material). Automatisch gebuchte Drucke stehen dagegen im <b>Verlauf</b>; die rote Zahl dort heißt „zu bewerten“.
        <br><b>„Ende nicht gesehen“:</b> Die App war beim Ende nicht dabei und weiß nicht, ob der Druck geklappt hat (bei Klipper fragt sie vorher den Verlauf von Moonraker).
        War er schon gebucht, prüfst du Menge und
        Ergebnis im Verlauf, sonst erfasst du ihn. Kann die App zwei Drucke mit gleichem Namen nicht unterscheiden, bucht sie den zweiten nicht. Erfasse ihn
        nur, wenn du wirklich zweimal gedruckt hast, sonst verwirf ihn.`,
              'nicht erkannt fehlt buchen zu erfassen vom drucker grund warum', '#printer?t=record'],
    ['Drucker & Drucke', 'Wie trage ich ein Teil als Fehldruck ein?',
      `Im Verlauf den Druck antippen und <b>Fehldruck</b> mit Grund wählen, oder <b>Teilweise</b> (z. B. 6 von 8 gut). Das Filament bleibt abgezogen, die Auswertung
        „Wo hakt es?“ zählt die Gründe.`, 'bewerten schlecht spaghetti', '#printer?t=history&f=d-list'],
    ['Drucker & Drucke', 'Warum fehlen die Gramm?',
      `Bei einem Druck ohne Gramm hat die App kein Filament abgebucht. Das passiert, wenn die App die Druckdatei beim Start nicht lesen konnte, wenn dein Drucker keine Angaben
        zum Verbrauch liefert oder wenn du ohne Rolle gebucht hast. Im <b>Verlauf</b> zeigt <b>Ohne Gramm</b> alle betroffenen Drucke. Dort tippst du auf
        <b>Filament nachtragen</b> oder, wenn nichts abzuziehen ist, auf <b>Braucht keins</b>. Liegt die Druckdatei noch in der App, schlägt
        <b>Gramm aus der Druckdatei</b> die Werte vor. Mit <b>Druckdatei nachholen</b> (Einstellungen › Funktionen, ab Werk aus, nicht an echtem Gerät geprüft) holt
        die App die Datei auch vom Drucker (Bambu, Klipper, OctoPrint). Die App bucht erst, wenn du zustimmst.`,
              'gramm fehlen ohne verbrauch nicht abgezogen nachtragen filament leer 0 g druckdatei holen', '#printer?t=history&f=nograms'],
    ['Drucker & Drucke', 'Wie setzen sich die Druckkosten zusammen?',
      'Filament (Preis der Rolle je Gramm) + Strom (gemessen oder Druckzeit × Watt × Strompreis) + Verschleiß (Anschaffungspreis ÷ Lebensdauer in Stunden) + ' +
      'Verbrauchsmaterial je Stunde, dazu Kleinteile und Fehldruck-Aufschlag. Bei „Verkauf“ ' +
        'kommt die Marge des Projekts dazu.', 'kosten kostet berechnung preis marge', '#analysis'],
    ['Drucker & Drucke', 'Mein Strom kostet nachts weniger. Kann die App das rechnen?',
      'Ja. Unter <b>Einstellungen › Preise für die Berechnung › Strompreis nach Zeit</b> wählst du „Nach Uhrzeit“ und trägst die Zeiten mit ihrem Preis ein. Hast du einen ' +
      'dynamischen Tarif, wählst du „Aus Home Assistant“ und nennst den Sensor mit dem aktuellen Preis. Gemessenen Strom rechnet die App mit dem Preis der ' +
      'Zeit, in der er floss. Schon gebuchte Drucke bleiben, wie sie sind. „Schnell rechnen“ und das Angebot nehmen den Strompreis aus „Preise für die Berechnung“.',
        'strompreis nachtstrom tarif dynamisch uhrzeit home assistant sensor', '#settings?g=costs&f=tariff-form'],
    ['Drucker & Drucke', 'Wo stelle ich Strompreis und Druckerkosten ein?',
      `Den Strompreis unter <b>Einstellungen › Strom & Steckdosen</b> oder <b>Preise für die Berechnung</b> (dasselbe Feld), die Marge unter <b>Preise für die Berechnung</b>.
        Anschaffungspreis, Lebensdauer und Watt je Drucker unter
        <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> in der Karte des Druckers. Was ein Druck vorab kostet, zeigt <b>Schnell rechnen</b> (Mehr › Preis
        ausrechnen › Schnell rechnen).`,
          'strompreis kwh verschleiß lebensdauer anschaffung kostenrechner einstellen', '#settings?g=costs&f=set-form'],
    ['Lager & Rollen', 'Woher kommt der Farbcode einer neuen Rolle?',
      `Gibt es schon eine Rolle gleicher Sorte (Hersteller, Material, Farbe) mit Farbcode, übernimmt die neue ihn. Sonst schaut die App in die
        <b>Farbtabelle des Herstellers</b> (eingebaut: Filament Unger mit PLA+, PETG, ABS+ und SUNLU PETG, mit deutschen und englischen Farbnamen) und danach in die
        freie <b>Filament-Datenbank</b> (SpoolmanDB) mit rund 85 Herstellern, z. B. eSun, ELEGOO, Prusament, Creality, Polymaker, Bambu Lab, Overture, Anycubic.
        Die App übersetzt deutsche Farbnamen wie „Schwarz“ oder „Grau“ dafür; passt der Name nicht eindeutig, bleibt das Feld leer. Beim Einbuchen schlägt das
        Farbfeld dann auch die Farbnamen des Herstellers vor. Ein selbst eingetragener Farbcode hat immer Vorrang. Abschalten: <i>Einstellungen › Funktionen ›
        Farbtabellen der Hersteller</i>.`, 'farbcode hex farbe unger sunlu farbtabelle farbname', '#stock'],
    ['Drucker & Drucke', 'Wie kalkuliere ich einen Verkaufspreis oder ein Angebot?',
      `Im <b>Projekt</b> (Mehr › Preis ausrechnen › Projekte, oder <b>Mehr › Preis ausrechnen › Für ein Projekt</b>: dort ein offenes Projekt wählen) unten
        <b>Kalkulation / Angebot</b>: Stückzahl, eigene Arbeitszeit, Stundensatz, Extras (Verpackung, Versand), MwSt. und
        Rundung eintragen; die Marge steht oben im Projekt. Die App zeigt Selbstkosten, Stückpreis und Gesamtpreis. Grundlage sind die erfassten Drucke des Projekts
        oder, solange noch nichts gedruckt ist, eine Schätzung aus den geplanten Dateien. <i>Angebotstext kopieren</i> gibt einen kurzen Text ohne deine Kosten.
        Standardwerte: <i>Einstellungen › Preise für die Berechnung</i>. Abschalten: <i>Einstellungen › Funktionen › Kalkulation / Angebot</i>.`,
              'kalkulation angebot verkaufspreis stückpreis preis marge mwst stundensatz kunde buchhaltung', '#calculation?f=calc-add'],
    ['Drucker & Drucke', 'Erkennt die App, wie viele Mehrfarb-Einheiten am Drucker hängen?',
      'Ja, bei Bambu-Druckern: Sobald der Drucker verbunden ist, meldet er seine AMS (AMS 2 Pro, AMS lite, AMS HT, AMS 3H, AMS 3P) und die externe(n) Spule(n). ' +
        'Fehlen sie in der App, legt sie sie mit der richtigen Zahl an Fächern an (Meldung „🧩 AMS erkannt“). Die App ergänzt später angeschlossene AMS. Meldet der ' +
        'Drucker mehr externe Spulen oder beim großen AMS mehr Fächer, als du angelegt hast, erhöht sie die Zahl der Fächer. Sie löscht nichts und senkt keine Zahl. ' +
        'Das AMS 3H gibt es nur am H3C, das AMS 3P nur am P3C, je Drucker eines; AMS, AMS 2 Pro und AMS HT kommen zusätzlich dazu. ' +
        'Änderst du das Modell, legt die App ein großes AMS, das nicht mehr passt, in den Papierkorb. Vorher müssen die Rollen heraus. Bei den anderen ' +
        'Bambu-Modellen zeigt die App kein großes AMS. Kennt sie das Modell nicht, richtet sie sich nach der Zahl der Fächer. Im Bild stehen beim großen AMS ' +
        'die ungeraden Fächer vorn und die geraden hinten (beim 3H nicht an echtem Gerät geprüft). ' +
        'Namen und Variante (z. B. mit Sunlu-Haube) änderst du unter <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i>. ' +
        'Abschalten: <i>Einstellungen › Funktionen › Mehrfarb-Einheit automatisch erkennen</i>.',
      'ams erkennen anzahl wie viele automatisch anlegen einheiten ht lite 3h 3p externe spule fächer', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann ich mehrere Drucker verwalten?',
      'Ja, beliebig viele: Einstellungen › Drucker & Mehrfarb-Einheiten › + Weiteren Drucker hinzufügen. Jeder hat eigene Drucke, Meldungen, Wartung und Kosten; ' +
        'du ordnest die ' +
        'Mehrfarb-Einheiten dem ' +
        'Drucker zu. Drucker ohne Mehrfarb-Einheit (z. B. Prusa, Voron, Ender) bekommen automatisch ein Fach „Spule am Drucker“ (unter Fächer): dort die Rolle ' +
          'einlegen, die ' +
          'gerade dranhängt; die App bucht von ihr.', 'zwei drucker mehrere', '#settings?g=printer&f=prn-add'],
    ['Drucker & Drucke', 'Kann ich Zubehör und Ersatzteile einem Drucker zuordnen?',
      `Ja. Bei Ausgaben, Hotends und Druckplatten gibt es (ab zwei Druckern) das Feld <b>Gehört zu Drucker</b>. Unter <b>Mehr › Auswertung › Kosten je
        Drucker</b> stehen dann Anschaffung, Zubehör, Druckplatten, Filament und Strom je Drucker; jeder Drucker hat außerdem seine eigene Platte „liegt im Drucker“.
        Unter <b>Mehr › Auswertung › Ausgaben</b> filterst du oben nach Drucker.`, 'kosten je drucker zubehör ersatzteile zuordnen hotend', '#costs?f=add-exp'],

    ['Warteschlange & Druckordner', 'Brauche ich den Druckordner zum Drucken?',
      `Nein. Er ist nur für Dateien, die du <b>einplanen</b> (Warteschlange, Projekte) oder <b>ohne Drucker-Verbindung erfassen</b> willst. Gedruckt wird wie gewohnt
        aus deinem Slicer.`, 'freigabe samba netzlaufwerk', '#printer?t=queue'],
    ['Drucker & Drucke', 'Wo finde ich den Zugangscode meines Bambu-Druckers?',
      `Am Display des Druckers, je nach Modell:${helpAccessCodeListHtml()}`, 'zugangscode access code lan display bambu modell a1 p1s x1 h2d',
      '#settings?g=printer&f=code'],
    ['Drucker & Drucke', 'Findet die App meinen Drucker selbst?',
      '<b>Bambu Lab: ja.</b> Unter <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i> bzw. im Einrichtungs-Assistenten <b>Im Netz suchen</b> tippen. Nach etwa 6 ' +
        'Sekunden stehen alle ' +
        'eingeschalteten Bambu-Drucker im Heimnetz da, mit dem Namen, den du am Drucker vergeben hast, IP-Adresse, Modell und Seriennummer. Schon eingetragene sind ' +
          'markiert. Antippen übernimmt IP, Seriennummer und Modell; den <b>Zugangscode</b> tippst du vom Drucker-Display ab (<i>Einstellungen › Netzwerk</i>). <b>Klipper, ' +
            'OctoPrint, PrusaLink und Creality</b> findet dieselbe Suche auch (Funktion „Druckersuche auch für Klipper, OctoPrint, Prusa &amp; Creality“, Standard an): Sie ' +
              'fragt dazu die Geräte im Heimnetz an; nur lesen, nur auf Knopfdruck. Den API-Key bzw. das Passwort trägst du danach ein. Findet sie nichts: Drucker an ' +
                'und im selben Netz? Bei Docker im Bridge-Netz kommen die Meldungen der Bambu-Drucker nicht an; für die anderen dort das Heimnetz unter „Anderes Heimnetz ' +
                  'durchsuchen“ angeben.', 'drucker suchen finden netz automatisch ip seriennummer zugangscode mehrere drucker', '#settings?g=printer&f=printer-find'],
    ['Erste Schritte', 'Wie heißt die Adresse von Layerholm?',
      `Nach der Installation auf Proxmox oder dem Raspberry Pi: <code>http://layerholm.local:3000</code> (bzw. der Name des Containers mit
        <code>.local:3000</code>); das finden Handy, Windows und Mac ohne Einstellung am Router. Mit Caddy
        (<code>WITH_PROXY=1</code>) geht es auch ohne <code>:3000</code>. Docker/NAS: <code>http://&lt;IP des NAS&gt;:3000</code> bzw. der eigene Port. Unter Windows
        mit dem Setup: <code>http://localhost:3000</code> am PC selbst, vom Handy <code>http://&lt;IP des PCs&gt;:3000</code>. Geht der Name nicht, die IP-Adresse
        nehmen (steht im Router, z. B. FRITZ!Box <i>Heimnetz › Netzwerk</i>).`,
              'adresse url local name ip browser öffnen localhost', ''],
    ['Erste Schritte', 'Wie melde ich einen Fehler oder einen Wunsch?',
      `Tippe oben neben dem <b>?</b> auf den <b>Käfer</b>, dann steht die Seite, auf der du bist, schon im Text. Du findest das Melden auch unter
        <i>Mehr › Problem melden</i> und in der <b>Hilfe</b>: <b>Fehler melden</b> oder <b>Wunsch äußern</b>.
        Die App zeigt dir einen fertigen Text mit Version, System und Druckermodellen und schreibt keine Adressen, Namen und Schlüssel hinein.
        Ergänze deine Beschreibung. Auf <b>GitHub</b> (Bug melden mit kostenlosem Konto): Tippe <b>Text kopieren</b>, öffne die GitHub-Seite über den Link
        und füge den Text dort ein. Diese Meldung ist öffentlich, lies sie vor dem Absenden noch einmal durch. Oder du wählst
        <b>Per E-Mail senden</b>: Dein Mailprogramm öffnet sich mit Betreff und Text, und du sendest die Mail selbst ab. Der Entwickler sieht deine
        Mailadresse. Beim Lesen hilft ihm die KI Claude von Anthropic. Mehr dazu steht auf der Projektseite unter „Datenschutz“. Ob das Fenster jedes Mal fragt, stellst du unter
        <i>Einstellungen › Konto & Benutzer</i> (ohne Admin-Recht <i>Mein Konto</i>) bei „Fehler melden“ ein.
        Mit <b>Bilder hinzufügen</b> nimmst du bis zu fünf Bildschirmfotos oder Fotos dazu.
        Layerholm hängt sie nicht an: Du speicherst, kopierst oder teilst sie und fügst sie selbst ein. Layerholm selbst sendet nichts
        und speichert keine GitHub-Zugangsdaten. Ist weder Projektseite noch Adresse eingetragen, gibst du den Text an die Person,
        von der du Layerholm hast. Bei Druckerproblemen hilft zuerst
        <i>Einstellungen › Drucker & Mehrfarb-Einheiten › Diagnose aufzeichnen</i>; dort öffnet <b>Problem melden</b> den passenden Text.`,
            'fehler problem melden bug käfer wunsch idee github konto issue feedback mail e-mail bild screenshot foto', '#report?f=report'],
    ['Sicherheit & Daten', 'Was passiert, wenn ich das Sicherungs-Passwort und den Wiederherstellungscode verliere?',
      `Dann kann niemand die verschlüsselten Sicherungen mehr öffnen: <b>Passwort und Wiederherstellungscode weg = Sicherung weg</b>. Die App speichert keins von beiden.
        Du brauchst eins davon zum Zurückspielen und für den Umzug auf einen neuen Rechner, nicht für die Nachtsicherung. Bewahre das Passwort im
        Passwortmanager und den ausgedruckten Code getrennt
        von Layerholm auf. Wer die Verschlüsselung übersprungen hat, hat
        Pakete im Klartext (auch auf dem NAS); die Übersicht warnt dann.
        Alte Sicherungen enthalten gelöschte Gäste noch bis zum Ablauf ihrer Aufbewahrung; die Löschliste löscht den Gast nach einem Zurückspielen wieder.
        Ist die Verschlüsselung später an, lassen sich solche Pakete nur nach einer Warnung und einer zweiten Bestätigung zurückspielen.`,
            'sicherung passwort verschlüsseln wiederherstellungscode vergessen verloren code ausdrucken', '#settings?g=backup'],
    ['Sicherheit & Daten', 'Wohin verbindet sich die App von selbst?',
      `Layerholm schickt keine Nutzungsdaten an die Autoren. Eine neue Installation verbindet sich von selbst nur für die <b>Update-Prüfung</b>: Sie fragt
        zweimal am Tag bei GitHub nach einer neuen Version (ab Werk an, abschaltbar). GitHub sieht dabei die Adresse deines Servers und dass Layerholm fragt.
        Die App installiert nichts von selbst, auf Klick nur mit dem Update-Helfer.
        <br>Die <b>Filament-Datenbank</b> lädt die App erst, wenn du sie brauchst, und hält sie dann wöchentlich aktuell. Die <b>Bambu-Fehlertexte</b> lädt sie
        nur, wenn ein Bambu-Drucker mit IP-Adresse eingetragen ist.
        <br>Sonst gibt es Verbindungen nach außen nur bei Funktionen, die du nutzt: Spulen-Tag-Datenbank (TigerTag), Preisprüfung bei Shops, ntfy,
        Telegram, Shelly Cloud, eine KI-Schnittstelle.
        <br>Bei <b>Fehler melden / Problem melden</b> zeigt dir die App einen fertigen Text zum Kopieren, mit Version, System und Druckermodellen.
        Layerholm sendet nichts: Du fügst den Text selbst bei GitHub als neue Meldung ein oder schickst ihn aus deinem eigenen Mailprogramm.
        Bilder bleiben in deinem Browser, bis du sie selbst weitergibst. Die Meldung bei GitHub ist öffentlich, also keine Passwörter, Adressen oder Namen
        hineinschreiben oder auf Bildern zeigen.`,
            'update prüfung github verbindung nach außen daten senden problem melden fehler melden datenschutz telemetrie', '#settings?g=features'],
    ['Drucker & Drucke', 'Kann ich einen Raise3D Pro2 anbinden?',
      `Ja, nur lesend und ab Werk aus: <i>Einstellungen › Funktionen › Für Fortgeschrittene</i> „Raise3D Pro2 lokal anbinden (nur lesen)“. Am Drucker unter
        <i>Machine › Developer</i> „Enable Remote Access API“ einschalten, das „Access password“ notieren. In der App den Typ „Raise3D Pro2 / Pro2 Plus (lokal, nur lesen)“
        wählen, IP-Adresse eintragen, das Passwort als Code. Die App zeigt Stand, Fortschritt, Restzeit, beide Düsen und Bett und steuert nichts. ${TERMS_UNCHECKED}
        Schick Rückmeldungen über <i>Hilfe › Fehler melden</i>.`,
            'raise3d pro2 plus remote access api nur lesen zwei düsen', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann ich einen Elegoo Centauri Carbon anbinden?',
      `Als Beta, an keinem echten Gerät geprüft, nur lesend und ab Werk aus: <i>Einstellungen › Funktionen › Für Fortgeschrittene</i> „Elegoo Centauri Carbon“.
        Danach beim Drucker den Typ „Elegoo Centauri Carbon“ wählen und die IP-Adresse eintragen. Die App zeigt Stand, Fortschritt, Restzeit, Temperaturen und
        Dateiname. Sie steuert nichts und kennt die CANVAS-Farben noch nicht. Gramm und Kosten trägst du beim Buchen ein. Stimmt etwas nicht, zeichne unter
        <i>Einstellungen › Drucker</i> eine Diagnose auf und schick sie über <i>Hilfe › Fehler melden</i>.`,
            'elegoo centauri carbon canvas sdcp beta nur lesen', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann ich einen Flashforge Adventurer 5M oder AD5X anbinden?',
      `Als Beta, an keinem echten Gerät geprüft, nur lesend und ab Werk aus: <i>Einstellungen › Funktionen › Für Fortgeschrittene</i> „Flashforge Adventurer 5M / AD5X“.
        Schalte am Drucker den Modus „Nur LAN“ ein. Wähle danach beim Drucker den Typ „Flashforge“ und trag IP-Adresse, Seriennummer und Zugangscode ein.
        Die App zeigt Stand, Fortschritt, Restzeit, Temperaturen, Dateiname und beim AD5X die Farben. Sie steuert nichts. Gramm und Kosten trägst du beim Buchen ein.
        Stimmt etwas nicht, zeichne unter <i>Einstellungen › Drucker</i> eine Diagnose auf und schick sie über <i>Hilfe › Fehler melden</i>.`,
            'flashforge adventurer 5m pro ad5x ifs nur lan beta nur lesen', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann ich einen Anycubic Kobra mit ACE Pro anbinden?',
      `Mit der Original-Firmware nicht: Ihre lokale Schnittstelle ist verschlüsselt und nur für die Programme von Anycubic gedacht. Das umgeht die App nicht.
        Mit der Community-Firmware „Rinkhals“ (auf eigene Gefahr, nicht von Anycubic) spricht der Drucker wie Klipper: Dann wähle den Typ „Klipper (Moonraker)“.
        Das ist an keinem echten Gerät geprüft. Ohne Anbindung erfasst du Drucke unter <i>Drucker › Druck erfassen</i>.`,
            'anycubic kobra 2 3 s1 ace pro rinkhals klipper lan modus', '#settings?g=printer'],
    ['Sicherheit & Daten', 'Warum sieht mein Gast keinen Knopf zum Hochladen?',
      `Modelle (3MF, STL) lädt ein Gast nur dann zu einem Wunsch hoch, wenn zwei Dinge an sind: in der App die Funktion
        <b>Gast-Zugang: Modelle der Gäste</b> (<i>Einstellungen › Funktionen</i>) und im Gast-Zugang selbst die Einstellung
        <code>GATEWAY_FILES=1</code>. Die App zeigt auf der Gäste-Seite, ob der Gast-Zugang Dateien annimmt. Fehlt die Einstellung dort, bekommt der Gast
        keinen Dateiknopf und keine Fehlermeldung.
        <b>Linux, Proxmox, Raspberry Pi:</b> Zeile <code>GATEWAY_FILES=1</code> in <code>/var/lib/layerholm-gateway/gateway.env</code>
        eintragen, dann <code>systemctl restart layerholm-gateway</code>.
        <b>Docker:</b> in der <code>docker-compose.yml</code> unter <code>environment</code> die Zeile <code>GATEWAY_FILES: "1"</code>
        setzen, dann <code>docker compose up -d</code>.
        <b>Home-Assistant-Add-on:</b> dafür gibt es keine Option, nimm die Docker-Installation.
        Die Höchstgröße je Datei ist ab Werk 50 MB, mit strenger Virenprüfung meist 25 MB. Die Karte mit dem Hinweis steht unter <i>Mehr › Gäste</i>.
        Fotos können Gäste nicht hochladen, solange die Funktion <b>Gast-Zugang: Fotos der Gäste</b> aus ist oder dem Gast-Zugang eine Virenprüfung
        (<code>GATEWAY_CLAMD</code>) fehlt. Im Home-Assistant-Add-on kannst du die Prüfung nicht einstellen. Mehr in der <code>OPERATION.md</code>.`,
          'gast datei hochladen upload modell 3mf stl knopf fehlt gateway_files pforte annehmen foto', '#guests'],
    ['Sicherheit & Daten', 'Was ist der Gast-Zugang?',
      `Er ist ein eigenes, kleines Programm für Gäste neben der App: Einladung, Konto, Wünsche, Nachrichten, Dateien und Abholtermine.
        Gäste gibt es nur hier, die App selbst hat keine Gast-Konten mehr. Ab Werk aus. Du verwaltest die Gäste unter <i>Mehr › Gäste</i>;
        ohne Gast-Zugang erklärt die Seite, wie du ihn einschaltest. Du kannst den Gast-Zugang auch nur im Heimnetz betreiben. Unter Docker und im Add-on geht das nicht.
        Ab Werk gilt er für Freunde. Druckst du für Kunden, schaltest du unter <i>Einstellungen › Drucken für andere</i> <b>Gäste sind auch Kunden</b> ein und trägst Impressum
        und Datenschutzerklärung ein (Beispieltexte mit Platzhaltern, keine Rechtsberatung); der Gast-Zugang zeigt sie
        öffentlich. Wer den Gast-Zugang betreibt, ist selbst verantwortlich, nicht der Autor.
        Der Einladungslink gilt nur einmal. Die feste Adresse zum späteren Anmelden (Adresse des Gast-Zugangs plus <code>/guest</code>) steht im Einladungstext
        und dauerhaft auf der Seite unter <i>Anmeldeseite für Gäste</i>, mit Kopieren und Ändern.
        Ob Gäste auch von außen kommen, stellst du dort unter <i>Zugang von außen</i> ein: aus (Vorgabe, mit <b>Speichern</b> übernehmen),
        an mit Zwei-Faktor (Code aus einer Authenticator-App, empfohlen)
        oder an mit sicherem Passwort. Weniger Schutz bestätigst du extra. Für Gäste gibt es noch keinen Passkey und keinen Fingerabdruck, für Konten in der App schon.
        Beim Autor lief sie aus dem Internet mit echten Gästen. Fotos und Dateien haben sie dabei noch nicht angehängt.
        <b>Lade zuerst nur Testgäste ein</b>. Einrichtung und Stand stehen in der
        <code>README.md</code> und der <code>OPERATION.md</code> im Projekt. Den Port 3101 nie nach außen freigeben, Port 3100 aus dem Internet nur hinter HTTPS
        (der Gast-Zugang lehnt Anfragen von außen ohne HTTPS selbst ab; steht dein Reverse-Proxy auf einem anderen Gerät, trägst du seine Adresse in
        <code>GATEWAY_PROXY_ADDRESSES</code> ein). Die App spricht mit dem Gast-Zugang immer über HTTPS (nur auf demselben Gerät geht http;
        Anleitung: <code>gateway/HTTPS-GUIDE.md</code>).`,
            'gast pforte gäste konto einladung port 3100 3101 pforte', '#guests'],
    ['Sicherheit & Daten', 'Mein Gast hat den Einladungslink verloren oder kommt nicht mehr rein. Was tun?',
      `Ist die Einladung noch nicht angenommen, tippe unter <i>Mehr › Gäste</i> auf <b>Neuen Link schicken</b>. Der alte Link gilt dann nicht mehr. Je Gast
        gehen höchstens 3 neue Links pro Stunde. Gibt es schon ein Konto, schalte unter <i>Einstellungen › Funktionen</i> <b>Gast-Zugang: Anmeldung
        zurücksetzen</b> ein und tippe beim Gast auf <b>Zugang zurücksetzen</b>. Der Link gilt 24 Stunden und nur einmal, du gibst ihn selbst weiter. Damit setzt der Gast
        ein neues Passwort und richtet den Authenticator neu ein. Bis dahin gilt der alte Zugang. Eine ältere Fassung des Gast-Zugangs kennt das nicht und meldet es.<br>
        Will er nur die Zwei-Faktor-Anmeldung nachholen oder das Handy wechseln, geht das in seinem Gast-Zugang unter <b>Mein Konto</b>.`,
          'gast link verloren abgelaufen neu schicken zugang zurücksetzen passwort vergessen authenticator handy weg wechseln zwei-faktor', '#guests'],
    ['Sicherheit & Daten', 'Wie erfährt mein Gast, dass der Druck zum Abholen bereit ist?',
      `Schalte <b>Gast-Zugang: Abholung</b> ein (<i>Einstellungen › Funktionen</i>). Ist der Wunsch gedruckt, sieht der Gast „Fertig“. „Abholbereit“ sieht er
        erst, wenn du beim Wunsch <b>Abholbereit melden</b> anhakst. Du kannst einen Hinweis dazuschreiben und mit <b>Foto vom fertigen Druck</b> ein Bild
        hochladen. Der Gast schlägt einen Abholtermin vor oder sagt zu.`,
          'abholung abholbereit termin gast foto fertig bescheid', '#wishes'],
    ['Warteschlange & Druckordner', 'Was heißt „reicht nicht“ in der Warteschlange?',
      `Die Farbe steckt in der Mehrfarb-Einheit, aber laut Restgewicht ist auf der Rolle weniger drauf, als der Druck braucht (plus etwas Reserve fürs Spülen). Dahinter steht eine
        <b>Ersatzrolle</b> aus dem Lager mit Lagerort: gleiche Sorte, sonst gleiches Material in ähnlicher Farbe. Lege sie in ein freies Fach und ordne sie in
        der App zu: Bei gleicher Sorte wechselt der Drucker selbst, und die App teilt den Verbrauch auf. Stimmt das Restgewicht nicht, die Rolle einmal wiegen.
        Abschalten: <i>Einstellungen › Funktionen › Reicht die Rolle?</i>`, '', '#printer?t=queue'],
    ['Lager & Rollen', 'Woher weiß die App, wann eine Rolle leer ist?',
      'Aus dem Verbrauch dieser Rolle in den letzten Wochen (mindestens 20 g, gerechnet auf mindestens 14 Tage). Die Rollenkarte zeigt unter „Leer“ die Vorhersage, die ' +
      'Lagerliste eine Sanduhr, ' +
        'wenn es in den nächsten drei Wochen so weit ist. Selten benutzte Rollen bekommen keine Vorhersage.', '', '#stock'],
    ['Lager & Rollen', 'Was bedeutet das Schloss an einer Rolle?',
      `Die Rolle ist noch <b>eingeschweißt</b>. Neu eingebuchte Rollen gelten als eingeschweißt (Haken je Position). Für viele Rollen auf einmal erscheint
        im Lager oben der Hinweis <b>„… neue Rollen: noch eingeschweißt?“</b>: antippen, Haken setzen oder wegnehmen,
        <i>Übernehmen</i>. Einzelne Rollen markierst du auf der Rollenkarte mit „Ist eingeschweißt“.
        Tippe dazu in der Lagerliste <b>auf die Rolle oder auf ⋯</b>. „Ist eingeschweißt“ steht nur bei neuen Rollen.
        Packst du eine aus, auf der Rollenkarte „Ausgepackt“ tippen; ab dann zählt die Zeit fürs
        Trocknen, auch wenn sie noch nicht angebrochen ist. Legst du sie in ein Fach, gilt sie ebenfalls als ausgepackt. Abschalten: <i>Einstellungen › Funktionen</i>.`,
      '', '#stock'],
    ['Lager & Rollen', 'Ich packe angebrochene Rollen in Vakuumbeutel oder eine Box. Wie sage ich das der App?',
      `Rollenkarte öffnen (in der Lagerliste auf die Rolle oder auf ⋯ tippen) und <b>Luftdicht verpackt</b> tippen. Solange zeigt die Lagerliste
        „luftdicht“ und die Zeit fürs Trocknen <b>pausiert</b>; es kommen keine Trocknen-Hinweise. Nimmst du sie heraus,
        <b>Ausgepackt</b> tippen (oder sie in die Mehrfarb-Einheit legen): Die Uhr läuft weiter, die Tage im Beutel zählen nicht mit. Für einen Trockenschrank oder eine
        große Box, in der viele Rollen wohnen, ist ein Lagerort mit Haken <i>trocken</i> bequemer. Abschalten: <i>Einstellungen › Funktionen › Luftdicht verpackte
        Rollen</i>.`,
              'vakuum vakuumbeutel beutel box trockenbox luftdicht trockenmittel silica verpackt trocknen', '#stock'],
    ['Einkauf', 'Kann ich eine Bestellmail vom Handy schicken?',
      `<b>Android:</b> Layerholm als App installieren (Browser-Menü › „App installieren“), dann in der Mail-App
        <i>Teilen › Layerholm</i>. Die App wertet die Mail sofort aus. <b>iPhone:</b> Das kann Safari nicht; teile die Mail stattdessen an deinen Telegram-Bot. Er
        erkennt Bestellbestätigungen und liest sie ein. Danach in der App unter <i>Einkauf › Bestellmail</i> prüfen.`, '', '#order-mail?f=m-text'],
    ['Einkauf', 'Wie hake ich beim Auspacken ab, was angekommen ist?',
      `Unter <i>Einkauf › Unterwegs</i> oben „Auspacken: Karton scannen“: Strichcode auf dem Karton fotografieren. Die App sucht die Sorte (einmal zuordnen, dann
        merkt sie sich den Code) und hakt die passende Rolle ab, bei mehreren Stück „2 von 3“. Danach „Ist da: Ware einbuchen“.
        Klappt das Foto nicht, tippst du die Nummer ins Feld darunter ein oder scannst sie mit einem Handscanner.`, '', '#inflow'],
    ['Lager & Rollen', 'Wie benutze ich einen USB-Scanner?',
      `Scanner einstecken (oder per Bluetooth koppeln) und den Strichcode auf dem Karton scannen. Der Scanner meldet sich als Tastatur, ein Klick in ein Feld ist nicht nötig.
        Die App erkennt ihn daran, dass die Zeichen viel schneller ankommen, als ein Mensch tippt. Was dann passiert, hängt von der Seite ab:
        <ul><li><b>Ware einbuchen:</b> Die App sucht die Sorte zum Code und legt eine Position an. Jeder weitere Scan derselben Sorte erhöht die Menge um 1. Kennt die App
        den Code noch nicht, fragt sie einmal „Welche Sorte ist das?“ und merkt es sich.</li>
        <li><b>Inventur:</b> wie ein fotografierter Strichcode, die App hakt die Rolle ab.</li>
        <li><b>Sonst:</b> das Lager zeigt die Sorte.</li></ul>
        Unten erscheint kurz der gelesene Code. Ein Scanner mit QR-Leser öffnet Deckel und Fächer ebenfalls. Für Kartons genügt ein 1D-Scanner (EAN, Code 128);
        QR-Deckel liest er nicht, dafür bleibt die Handy-Kamera. Abschalten: Einstellungen › Funktionen › <b>USB-Scanner</b>. ${TERMS_UNCHECKED_BLUETOOTH_SCANNER}`,
      'usb scanner handscanner strichcode barcode wareneingang inventur tastatur bluetooth', '#goods-receipt'],
    ['Warteschlange & Druckordner', 'Warum steht ein Druck noch in der Warteschlange, obwohl er läuft?',
      `Layerholm erkennt den laufenden Druck und markiert den Eintrag mit <b>Läuft gerade</b>, dann zählt er nicht mehr in der Zeitplanung.
        <b>Abgehakt</b> (bzw. bei mehreren Stück heruntergezählt) wird er erst, wenn der Druck <b>erfolgreich fertig</b> ist; bricht er ab, bleibt er stehen.
        Die App ordnet über den Dateinamen zu und ignoriert Zusätze wie „(2)“ oder „.gcode“, die Bambu Studio anhängt. Hast du die Datei im Slicer umbenannt,
        reicht es, dass sie höchstens 3 Stunden vor dem Druckstart über „Im Slicer öffnen“ geholt wurde und die Druckzeit grob passt.`,
              'warteschlange läuft bleibt stehen abhaken entfernen automatisch rausnehmen zeitplan dateiname umbenannt', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Schickt die Warteschlange Drucke an den Drucker?',
      `Nur wenn du es antippst. Die Warteschlange (Reiter <b>Drucker › Warteschlange</b>) sagt, was als Nächstes passt und auf welchem Drucker, mit
        <b>Empfohlen</b>: Filament geladen, Düse passt (Durchmesser aus der Datei gegen die verbaute Düse), Drucker frei. Ist er frei:
        <b>Im Slicer öffnen</b> (fertig geslict, dort drucken) oder, wenn du die Funktion „Datei direkt an Klipper, OctoPrint, PrusaLink senden“ eingeschaltet
        hast (ab Werk aus), bei Klipper, OctoPrint und PrusaLink <b>An … senden</b>, auf Wunsch nur hochladen.
        Am Eintrag steht der Knopf für den empfohlenen Drucker, die anderen findest du unter <b>Drucker, Reihenfolge und mehr</b>. Aus Archiv
        und Bibliothek geht das mit <b>Direkt drucken …</b> in einem Schritt. Starten nur, wenn du „Bett frei“ und „auf eigene Gefahr“ bestätigst. Von selbst
        startet nichts.`,
              'automatisch starten drucker frei direkt drucken senden empfohlen düse', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Schlägt die App mir den nächsten Druck vor?',
      `Ja, mit der Funktion <b>Nächsten Druck vorschlagen</b> (Einstellungen › Funktionen, ab Werk aus). Ist ein Drucker fertig, steht auf der Druckerseite, in der
        Warteschlange und in der Kachel der Startübersicht der Eintrag, der jetzt passt, mit Grund. Dazu schickt die App eine Meldung über Telegram, ntfy oder E-Mail,
        mit einem Link in die App. Starten musst du selbst: <b>Starten …</b>, abhaken, dass das Druckbett leer ist, und „auf eigene Gefahr“ bestätigen. <b>Anderen vorschlagen</b>
        zeigt den nächsten passenden Eintrag, <b>Heute nicht mehr</b> blendet den Vorschlag für diesen Drucker bis morgen aus. Nach einem Fehldruck oder Abbruch
        kommt der nächste Vorschlag erst, wenn du den Druck erfasst und bewertet oder verworfen hast. Passt nichts, sagt dir die App warum.`,
              'nächster druck vorschlag vorschlagen fertig druckbett automatisch', '#printer?t=queue'],
    ['Drucker & Drucke', 'Sagt mir die App, ob ich ein Modell verkaufen darf?',
      `Nur so weit die Datei es selbst angibt. Mit der Funktion <b>Lizenz-Hinweis</b> (Einstellungen › Funktionen, ab Werk aus, braucht die Modell-Bibliothek)
        zeigt die App beim Kalkulieren mit Verkaufspreis, im Projekt mit Kunde oder Verkauf und beim Buchen im Produktbestand, was die eingetragene Lizenz
        sagt. Creative-Commons-Kürzel erklärt sie, jede andere Lizenz zeigt sie wörtlich. Den Druck zum Modell findet sie über den Dateinamen. Ohne Angabe
        in der Datei siehst du nichts, und das heißt nicht, dass du verkaufen darfst. Die App sperrt nichts. Das ist keine Rechtsberatung.`,
              'lizenz verkaufen dürfen creative commons nc urheber modell makerworld', '#library'],
    ['Drucker & Drucke', 'Erinnert mich die App, wenn etwas nicht abgeholt wird?',
      `Ja, mit der Funktion <b>An Abholung erinnern</b> (Einstellungen › Funktionen, ab Werk aus). Liegt ein fertiger Druckwunsch oder ein fertiges Projekt für
        jemanden länger als 7 Tage da, steht es oben auf den Seiten <b>Druckwünsche</b> und <b>Projekte</b> und unter <b>Wartet auf dich</b>. Die Zahl der Tage
        stellst du in der Karte ein. Um zehn Uhr morgens schickt dir die App dazu eine Meldung über Telegram, ntfy oder E-Mail, einmal je Wunsch oder Projekt und
        ohne Namen. <b>Später erinnern</b> auf der Karte schiebt den Punkt um dieselben Tage.
        Unter <b>Wartet auf dich</b> blendet es ihn wie jeden Punkt dort für einen Tag aus,
        nur für dein Konto. Dem Gast schickt die App nichts. Sie löscht nichts und setzt keine Frist.`,
              'abholung abholen erinnern fertig liegt wunsch projekt später', '#wishes'],
    ['Warteschlange & Druckordner', 'Was passiert, wenn bei einem Druck Teile fehlen?',
      `Mit der Funktion <b>Fehlende Teile nachdrucken</b> (Einstellungen › Funktionen, ab Werk aus) fragt die App nach dem Bewerten, wenn ein Druck
        <b>teilweise gut</b> oder ein <b>Fehldruck</b> war, ob du nachdrucken willst. Sagst du ja, liegt die Arbeit wieder in der Warteschlange, mit Projekt,
        Kunde, Druckwunsch und Preis wie vorher, und am Eintrag steht, wie viele Teile fehlen. Eine geslicte Datei kann die App nicht zerlegen: Der Drucker druckt
        die ganze Platte. Brauchst du nur die fehlenden Teile, slice sie neu. Bricht der Drucker ab, bleibt der Eintrag offen und die App fragt nicht.
        Die App startet nichts von selbst. Offene Fragen stehen über der Warteschlange und unter <b>Wartet auf dich</b>.
        Sagst du <b>Nicht nachdrucken</b>, zeigt ein Druckwunsch nur die Teile als gedruckt, die es gibt, etwa 7 von 10. Abschließen kannst du ihn trotzdem.
        Ist gar kein Teil gedruckt, bleibt der Wunsch angenommen: Plane ihn neu ein oder lehne ihn ab. Löschst du den Fehldruck oder bewertest ihn auf gut,
        zählen die Teile wieder. Nimmst du einen Nachdruck aus der Warteschlange, fragt die App noch einmal:
        bei einem Druckwunsch immer, sonst nur, wenn der Druck höchstens 14 Tage alt ist. Löschst du den Fehldruck oder bewertest du ihn auf gut, verschwindet auch ein Nachdruck,
        der noch nicht begonnen hat.`,
              'fehlende teile nachdrucken teilweise gut fehldruck ausschuss noch mal drucken', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Wann wird welcher Drucker frei?',
      `Schalte die Funktion <b>Zeitleiste je Drucker</b> ein (Einstellungen › Funktionen, ab Werk aus). Die Warteschlange zeigt dann je Drucker eine Zeile mit Balken:
        den laufenden Druck mit der Restzeit vom Drucker und danach die geplanten Einträge. Welcher Drucker einen Eintrag bekommt, schlägt die App vor. Sie rechnet wie beim
        Zeitplan in der Warteschlange. <b>◆</b> markiert den Termin. Passt er nicht mehr, steht das beim Eintrag. Die Angaben als Text stehen unter
        <b>Plan als Liste</b>, dort findest du unter <b>Nicht eingeplant</b> auch die Einträge ohne Druckzeit. 
        Tippst du einen Eintrag an, springt die Seite zu seiner Karte. Die Zeitleiste startet nichts.`,
              'zeitleiste zeitplan frei termin liefertermin balken plan drucker wann', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Warum fragt die App vor dem Start nach der Druckplatte?',
      `Die geslicte Datei (3MF) sagt, für welche Platte sie gemacht ist. Vor dem Start über <b>An … senden</b> fragt die App, ob diese Platte drauf liegt. Hast
        du unter <b>Druckplatten</b> eine passende als „im Drucker“ eingetragen, fragt sie nicht. Liegt dort eine andere, nennt die App sie dir. Mit <b>Nicht mehr
        fragen</b> schaltest du die Frage aus, ein Admin schaltet sie unter <b>Einstellungen › Funktionen › Frage nach der Druckplatte</b> wieder ein. Die Frage
        ändert nichts an dem, was der Drucker bekommt. Steht in der Datei nichts, fragt die App nicht.`,
              'druckplatte bauplatte pei plate frage start senden nicht mehr fragen', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Sehe ich beim Drucker, dass eine Wartung fällig ist?',
      `Ja. Die Druckerseite, das Werkstatt-Tablet, die Kachel auf der <b>Startübersicht</b> und das Fenster <b>An … senden</b> nennen die fälligen Aufgaben. Der
        Hinweis sperrt nichts, du kannst trotzdem starten. Ausschalten: <b>Einstellungen › Funktionen › Fällige Wartung am Drucker zeigen</b>.`,
              'wartung fällig überfällig drucker kachel hinweis starten', '#maintenance'],
    ['Warteschlange & Druckordner', 'Wie blende ich die kleinen Rollen unter dem Drucker aus?',
      `Schalte unter <b>Einstellungen › Funktionen</b> den Punkt <b>Eingelegte Rollen auf der Druckerseite</b> aus. Der Reiter mit den Fächern bleibt, wie er ist.`,
              'ams übersicht klein rollen spulen fächer ausblenden abschalten druckerseite', '#settings?g=features'],
    ['Warteschlange & Druckordner', 'Mein Bambu-Drucker hat eine neue IP-Adresse. Muss ich sie eintippen?',
      `Nicht unbedingt. Schalte <b>Einstellungen › Funktionen › Bambu nach neuer IP wiederfinden</b> ein. Ist ein Drucker ein paar Minuten nicht erreichbar, sucht die
        App im Heimnetz nach seiner Seriennummer. Antwortet unter der neuen Adresse dasselbe Zertifikat, stellt sie um, meldet das und nennt die alte Adresse.
        Zeigt das Gerät dort ein anderes Zertifikat, ändert sie nichts. Kennt sie noch keines, fragt sie auf der Druckerseite, ob sie die Adresse übernehmen soll. In Docker
        und in getrennten Netzen kommt die Suche oft nicht durch, dann trägst du die Adresse selbst ein. ${TERMS_UNCHECKED}`,
              'ip adresse neu gewechselt drucker finden suche router dhcp docker', '#settings?g=printer&f=printer-find'],
    ['Warteschlange & Druckordner', 'Kann ich einen Aufkleber auf den Drucker kleben, der seine Seite öffnet?',
      `Ja. Auf der Druckerseite öffnest du <b>Verwalten</b> und tippst auf <b>Aufkleber für den Drucker</b>.
        Dort druckst du einen QR-Aufkleber, mit Etikettendrucker im Netz oder über den
        Druckdialog. Mit <b>NFC-Aufkleber</b> in den Funktionen kannst du auch einen Chip beschreiben; die App liest ihn vorher und fragt, bevor sie etwas
        überschreibt. Im Code steht nur die Nummer des Druckers, keine Netzwerkadresse und kein Zugangscode. Er bleibt gültig, wenn du den Drucker umbenennst oder
        eine Sicherung zurückspielst. NFC für den Drucker: ${TERMS_UNCHECKED}`,
              'qr aufkleber nfc etikett drucker öffnen scannen', '#printer?t=live&f=printer-sticker'],
    ['Warteschlange & Druckordner', 'Kann ich mir zu einem Drucker etwas notieren?',
      `Ja. Auf der Druckerseite öffnest du <b>Verwalten</b> und tippst auf <b>Zettel schreiben</b>, zum Beispiel „linke Düse tauschen“. Der Zettel steht mit Datum und
        deinem Namen auf der Kachel, auf der Druckerseite und im Fenster <b>An … senden</b>. <b>✓ Erledigt</b> hakt ihn ab. Konten mit „Nur ansehen“ lesen ihn,
        Gäste sehen ihn nicht. Ausschalten: <b>Einstellungen › Funktionen › Notizzettel je Drucker</b>.`,
              'notiz notizzettel zettel merken drucker düse erledigt', '#printer?t=live&f=printer-note'],
    ['Warteschlange & Druckordner', 'Kann ich die Raumtemperatur oder einen Türsensor beim Drucker sehen?',
      `Ja, wenn du Home Assistant verbunden hast. Schalte <b>Einstellungen › Funktionen › Sensoren aus Home Assistant am Drucker</b> ein. Danach wählst du unter
        <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> je Drucker bis zu vier Sensoren, gibst ihnen eine kurze Bezeichnung und sortierst sie. Die Werte stehen auf
        der Druckerseite, im Werkstatt-Tablet und auf der Startübersicht, mit der Zeit seit der letzten Änderung. Antwortet Home Assistant nicht oder meldet es den Sensor als nicht
        verfügbar, steht dort ein Strich mit dem Grund. Steht ein Wert ungewöhnlich lange, sieh nach, ob der Sensor noch sendet.
        Die App liest nur, sie schaltet nichts und speichert keinen Verlauf. ${TERMS_UNCHECKED}`,
              'home assistant sensor temperatur tür fenster luftfeuchte drucker kachel werte', '#settings?g=printer'],
    ['Warteschlange & Druckordner', 'Wird ein geplanter Druck automatisch abgehakt?',
      'Ja, wenn der Druck am Drucker so heißt wie der geplante Druck (Dateiname ohne Endung). Während er läuft, steht „läuft gerade“ dabei; ist er gut fertig, zählt die ' +
        'App die Anzahl herunter. Datei also vor dem Drucken nicht umbenennen.', 'abhaken erledigt name erkennen', '#printer?t=queue'],

    ['Einkauf', 'Welchen Link soll ich beim Einkauf eintragen?',
      `Am besten den <b>Herstellerlink</b> (Produktseite bei polymaker.com, bambulab.com …). Dort steht fast immer die EAN, und über die findet die Shop-Suche genau
        dieses Produkt in anderen Shops.`, 'link ean hersteller', '#purchase'],
    ['Einkauf', 'Lohnt sich eine 3- oder 5-kg-Rolle?',
      `Nennt der Shop das Gewicht im Produktnamen, zeigt die App den <b>Preis pro kg</b> im Einkaufszettel und in der Shop-Suche. Sind dort verschiedene Größen
        dabei, ist der günstigste pro kg grün markiert.`, 'preis pro kg kilopreis großrolle 3 kg 5 kg vergleich', '#purchase'],
    ['Einkauf', 'Warum wird bei Amazon kein Preis angezeigt?',
      'Amazon lässt Preise nicht automatisch abfragen. Die App speichert den Link; den Preis trägst du bei Bedarf selbst unter „Dein Preis“ ein.',
        'amazon preis fehlt', '#purchase'],
    ['Einkauf', 'Die Versandkosten fehlen oder stimmen nicht.',
      'Die App erkennt meist nur „versandfrei ab …“. Fehlende Beträge einmal unter <b>Einkauf › Versandkosten</b> eintragen; die App überschreibt sie nicht mehr.',
        'versand porto', '#purchase'],
    ['Einkauf', 'Was ist der Unterschied zwischen „Unterwegs“ und „Ware einbuchen“?',
      '<b>Unterwegs</b> = bestellt, noch nicht da. <b>Ware einbuchen</b> = angekommen und gebucht, erst dann zählt es zum Bestand. Buchst du weniger als bestellt, ' +
        'bleibt der Rest unter „Unterwegs“. Kommt er nicht mehr, tippe nach dem Buchen auf <b>Rest kommt nicht mehr</b>. Vom Versand bekommt jede Teillieferung ' +
        'ihren Anteil. Kostet eine Lieferung extra Versand, trag ihn unter <b>Zusätzlicher Versand für diese Lieferung</b> ein.',
      'bestellt geliefert rest teillieferung versand porto', '#inflow'],
    ['Einkauf', 'Brauche ich eine KI, um Bestellmails einzulesen?',
      'Nein. Bekannte Shops (Bambu Lab, Sunlu, Amazon, Polymaker, Filament Unger u. a.) erkennt die App ohne KI. Nur Mails anderer Shops liest eine KI; ohne trägst du ' +
        'diese von Hand ein.', 'bestellmail ki ohne', '#order-mail?f=m-text'],

    ['Benachrichtigungen & Telegram', 'Ich bekomme keine Meldungen aufs Handy.',
      `Unter <b>Einstellungen › Benachrichtigungen & E-Mail</b> „Testnachricht senden“ drücken. Bei Telegram muss der Chat gefunden sein (dem Bot vorher „Hallo“ schreiben).
        Prüfe auch die Ruhezeit und ob die Meldung dort angehakt ist. Sicherheitsmeldungen brauchen kein Häkchen und keine Ruhezeit, nur einen eingerichteten Weg.
        Bei ntfy darf die Adresse nicht weiterleiten und keinen Benutzer
        mit Passwort enthalten.`, 'push keine nachricht ntfy telegram', '#settings?g=notify&f=nf-form'],
    ['Benachrichtigungen & Telegram', 'Warum beantwortet der Bot meine Frage nicht?',
      'Befehle wie /drucker oder kurze Suchen wie „petg schwarz“ beantwortet der Bot immer. ' +
        'Ganze Fragen („Wie viel PLA habe ich noch?“) beantwortet er nur mit eingerichteter KI. ' +
        'Ohne KI verweist der Bot auf /hilfe.', 'bot frage ki antwort', '#settings?g=ki'],

    ['Strom & KI', 'Welche Steckdosen werden unterstützt?',
      'Shelly (Gen2 oder neuer, auch Leisten), Tasmota, FRITZ!DECT 200/210 und jede Steckdose, die Home Assistant kennt (Zigbee, Tapo, Eve …). ' +
        'Shelly, Tasmota und Home Assistant gehen auch ohne Strommessung; dann schaltet die App nur. Hat ein Tasmota-Gerät mehrere Relais, wählst du ' +
          'jedes einzeln wie bei einer Leiste. Hat es nur einen Zähler für alles, zählt der bei Relais 1. ' + TERMS_UNCHECKED_OUTLETS,
          'steckdose shelly tasmota fritz messung relais',
        '#settings?g=power'],
    ['Strom & KI', 'Wie übernehme ich Steckdosen aus Home Assistant?',
      `Du trägst statt einer IP-Adresse eine Steckdose aus Home Assistant ein, egal von welchem Hersteller. Unter <i>Zugänge</i> Adresse und Zugangsschlüssel von Home Assistant
        eintragen (als Home-Assistant-Add-on nicht nötig). Dann unter <b>Einstellungen › Strom &amp; Steckdosen</b> auf <b>Aus Home Assistant wählen</b> tippen. Oben stehen die
        Sensoren mit Leistung in Watt. Energie und Schalter hat die App über den Namen zugeordnet, prüf das. Darunter <i>Nur schalten, ohne Messung</i>
        mit Suche. Anhaken, <i>Übernehmen</i>, <i>Speichern</i>, dann <i>Drucker</i> zuordnen. Ohne Schalter kann Layerholm die Dose nicht schalten.
        ${TERMS_UNCHECKED_OUTLETS}`,
            'home assistant steckdose übernehmen wählen sensor schalter token add-on zigbee tapo', '#settings?g=power'],
    ['Strom & KI', 'Meine Steckdosenleiste hat eine neue IP bekommen.',
      'Bei Shelly-Leisten findet die App die Leiste an ihrer MAC-Adresse wieder (sucht alle 10 Minuten) und übernimmt Zuordnung und Verlauf. Trägst du die neue IP selbst ' +
        'ein, übernimmt die App die Zuordnung ebenfalls. Tipp: im Router eine feste IP vergeben.', 'ip geändert mac dhcp', '#settings?g=power'],
    ['Strom & KI', 'Kann ich mein ChatGPT- oder Claude-Abo nutzen?',
      'Nein, ein normales Abo geht nicht. Du brauchst einen API-Schlüssel (console.anthropic.com bzw. beim Anbieter), abgerechnet nach Nutzung, bei ein paar Mails im ' +
        'Monat Cent-Beträge. Oder einen eigenen Ollama-Server, dann kostet es nichts.', 'abo api schlüssel kosten', '#settings?g=ki'],

    ['Drucker & Drucke', 'Was bedeutet „Das wurde gerade schon gebucht …“?',
      'Die App hat einen Doppelklick erkannt: Dieselbe Eingabe kam beim Druck erfassen, beim Einbuchen oder bei einer Zahlung, Gutschrift oder Mahnung binnen weniger ' +
        'Sekunden zweimal an. Die App bucht nichts doppelt. Sieh erst im Verlauf bzw. in der Liste nach, bevor du es noch einmal abschickst.',
      'doppelt gebucht doppelklick zweimal gerade schon gebucht sperre', '#printer'],
    ['Lager & Rollen', 'Wo sehe ich, welche Hotends verbaut sind?',
      '<i>Einstellungen › Drucker &amp; Mehrfarb-Einheiten</i>, je Drucker der Abschnitt <b>Verbaute Hotends</b>: Platz, Größe, Flow und Seriennummer, jeweils mit Bearbeiten. ' +
        'Darunter stehen die Düsen im Lager, die diesem Drucker zugeordnet sind, mit Stückzahl. ' +
        'Bei der Bambu H2C liest die App zusätzlich, was in welcher Düse steckt. Die Zähler-Kacheln unter <i>Lager › Düsen &amp; Hotends</i> filtern die Liste; ein zweiter Tipp ' +
          'hebt den Filter auf. Ab zwei Druckern wählst du dort <b>nach Bezeichnung</b> oder <b>nach Drucker</b>.',
      'hotend verbaut düse flow größe platz h2c', '#settings?g=printer'],
    ['Lager & Rollen', 'Wie wechsle ich eine Düse?',
      'Tippe an der verbauten Düse auf <b>Wechseln</b>, unter <i>Lager › Düsen &amp; Hotends</i> oder unter <i>Einstellungen › Drucker &amp; Mehrfarb-Einheiten</i>. ' +
        'Wähle die neue aus dem Lager und sag, wohin die alte kommt: <b>Ins Lager</b>, <b>Defekt</b> oder <b>Entsorgt</b>. Die neue bekommt Drucker und Platz der alten. ' +
        'Direkt danach holst du mit <b>Rückgängig</b> den Stand davor zurück. Eine Düse im Lager behält ihren Drucker; beim Wechseln stehen die Düsen dieses Druckers oben.',
      'düse hotend nozzle wechseln tauschen ausbauen einbauen lager platz belegt', '#nozzles?f=nozzles-list'],
    ['Erste Schritte', 'Was fragt der Einrichtungsassistent?',
      'Fünf kurze Schritte: <b>Was möchtest du nutzen?</b> (nur für dich, Freunde oder Verkauf), <b>Drucker verbinden</b> (<b>Im Netz suchen</b> oder <b>Von Hand ' +
        'eintragen</b>), ' +
        '<b>Aufs Handy holen</b> (QR-Code), <b>Sicherung</b> (Hinweis auf die Nachtsicherung; ' +
        'die Knöpfe heißen <b>Später entscheiden</b> und <b>Verschlüsseln und weiter</b>) und <b>Erste Rolle</b>. Mit <b>Beispieldaten laden</b> ' +
        'probierst du alles mit erfundenen Daten aus; <b>Assistent beenden</b> geht jederzeit. Mit <b>Esc</b> legst du ihn nur beiseite: ' +
        'Oben in der App steht dann <b>Assistent fortsetzen</b>. ' +
        'Nach dem letzten Schritt führt dich die App zu deiner ersten Rolle. Hast du einen Drucker gewählt, trägst du ihn vorher ein.',
      'assistent einrichtung einrichtungsassistent schritte überspringen beispieldaten erste rolle start', '#stock'],
    ['Sicherheit & Daten', 'Was bleibt beim Zurückspielen einer Sicherung erhalten?',
      'Aktuell bleiben Konten, Passwörter, API-Schlüssel und die Einladungen des Gast-Zugangs, alle Rechnungen mit Zahlungen und Mahnungen sowie Projekte ' +
      'und Kunden mit Rechnung; gelöschte Gäste ' +
        'und anonymisierte Kunden bleiben gelöscht. Lager, Drucke und der Rest kommen aus der Sicherung. Vorher sichert die App den Stand davor („Stand vorher“). ' +
        '<b>Jetzt sichern</b> ersetzt das heutige Paket; das erste Paket des Tages bleibt bis zum nächsten Tag mit Sicherung als ' +
        '<code>layerholm-JJJJ-MM-TT-HHMM.tar</code>. Beim ersten Start einer neuen Fassung ' +
        'entsteht <code>before-update-…</code>, ein Stand zum Zurückgehen (höchstens zwei, längstens 90 Tage).',
      'zurückspielen wiederherstellen stand vorher before-update vorher-update jetzt sichern früherer stand konten bleiben', '#settings?g=backup&f=import-settings'],
    ['Sicherheit & Daten', 'Wo finde ich das Passwort der Netzwerkfreigabe?',
      'Die Freigabe gibt es nur, wenn das Installationsskript unter Linux oder Proxmox sie eingerichtet hat. ' +
      'Das Passwort steht nicht in seiner Ausgabe. Auf dem Rechner der App zeigt es <code>grep SMB_PASSWORD /etc/default/layerholm</code>; ' +
      'Adresse und Benutzer (<code>druck</code>) ' +
        'nennt das Skript am Ende der Installation.',
      'smb freigabe passwort netzlaufwerk druck benutzer SMB_PASSWORD', '#settings?g=backup'],
    ['Sicherheit & Daten', 'Wie sichere ich meine Daten?',
      `Die App legt jede Nacht eine Kopie an und behält sie gestaffelt (Vorgabe: 7 Tage, 4 Wochen, 12 Monate). Herunterladen und zurückspielen
        kannst du sie unter <b>Einstellungen › Datensicherung &amp; Export</b>. Läuft Layerholm in einem Container, sichere auch den Container regelmäßig.`,
        'backup sicherung export', '#settings?g=backup&f=backup-settings'],
    ['Sicherheit & Daten', 'Was passiert, wenn die Platte vollläuft?',
      `Die App prüft stündlich den freien Platz. Unter 1000 MB räumt sie alte Druckdateien und das Archiv auf. Unter 300 MB speichert sie
        keine neuen Druckdateien, Kamerafotos und Archivkopien mehr (Drucke werden weiter gebucht) und räumt in dieser Reihenfolge: Reste abgebrochener
        Sicherungen, frühere Stände eines Tages, ältere „Stand vorher“, ältere
        Medienpakete und Nachtsicherungen (das Neueste bzw. die drei neuesten bleiben) und erst zuletzt Original-Fotos, die älter als 180 Tage sind. Admins bekommen
        beim Öffnen der App einen Hinweis („Morgen erinnern“ möglich); dazu kommt eine Benachrichtigung über den gewählten
        Weg (Telegram, E-Mail, ntfy); abschaltbar unter <b>Einstellungen › Benachrichtigungen & E-Mail</b> („Speicherplatz knapp / voll“). Ist beim Speichern kein Platz
        mehr, nennt die App die Ursache und lässt die bisherige Datei unverändert.
        Übersicht und Grenzen: <b>Einstellungen › Speicherplatz</b>. Mehr Platz: Platte des Containers in Proxmox vergrößern.`,
            'speicher platz voll festplatte disk archiv fotos aufräumen', '#settings?g=storage&f=stor-form'],
    ['Sicherheit & Daten', 'Wie lösche ich gezielt einzelne Videos, Fotos oder Dateien?',
      `Nur als Admin: <b>Einstellungen › Speicherplatz › Aufräumen mit Auswahl</b>. Dort klappst du eine Art auf (Zeitraffer-Videos, Fotos, Druckarchiv, Druckdateien,
        Warteschlange, Sicherungen), siehst jede Datei mit Größe und Datum, setzt Häkchen und tippst auf <i>Ausgewählte löschen</i>. Mit „Älter als … Tage“ blendest du
        neuere Dateien aus und wählst alle angezeigten auf einmal. Vor dem Löschen fragt die App mit Anzahl und Größe nach. Hängt eine Datei an einem Druck, einem
        Projekt oder einem offenen Eintrag der Warteschlange (oder ist sie im Druckordner die einzige Kopie), steht das in der Liste und in der Rückfrage. Die
        neuesten Sicherungen bleiben immer. Jede Löschung steht im Protokoll (<b>Mehr › Status &amp; Updates</b>). Abschalten: <b>Einstellungen › Funktionen</b> › „Daten aufräumen
        mit Auswahl“.`,
            'aufräumen löschen auswahl zeitraffer video fotos archiv druckdateien warteschlange sicherungen speicher platz häkchen älter', '#settings?g=storage&f=stor-clean'],
    ['Sicherheit & Daten', 'Wie vergrößere ich die Festplatte in Proxmox?',
      `Vorher prüfen, ob der Proxmox-Speicher (meist <i>local-lvm</i> › Übersicht) genug frei hat, und ein Backup machen. Dann den Container anklicken ›
        <i>Ressourcen</i> › Zeile <b>Root-Disk</b> › <i>Volume-Aktion › Größe ändern</i> und bei „Größenzuwachs (GiB)“ eintragen, wie viel
        <b>dazukommen</b> soll (z. B. 4). Oder in der Proxmox-Shell: <code>pct resize &lt;CT-ID&gt; rootfs +4G</code>. Geht im laufenden Betrieb; prüfen im Container mit
        <code>df -h /</code>. Verkleinern geht nicht.`,
            'festplatte vergrößern erweitern proxmox resize disk speicher mehr platz rootfs', '#settings?g=storage&f=stor-occupancy'],
    ['Drucker & Drucke', 'Kann Klipper (Moonraker) den Verbrauch an Layerholm melden?',
      'Ja. <b>Einstellungen › Spoolman-Schnittstelle</b> einschalten und in <code>moonraker.conf</code> einen Abschnitt <code>[spoolman]</code> mit <code>server: ' +
        'http://&lt;Layerholm-Adresse&gt;</code> eintragen. In Klipper mit <code>SET_ACTIVE_SPOOL ID=…</code> die Rollen-Nummer aus Layerholm setzen. Bucht Layerholm ' +
          'den Druck schon selbst ab, zählt nur das (nichts doppelt).', 'klipper moonraker spoolman verbrauch melden set_active_spool octoprint orcaslicer',
            '#settings?g=spoolman'],
    ['Drucker & Drucke', 'Kann ich Layerholm in Home Assistant sehen?',
      `Ja. <b>Einstellungen › Home Assistant</b>: über MQTT (ein Meldedienst für Geräte; Mosquitto-Add-on) oder direkt mit dem HA-Token.
        Dann gibt es Sensoren für Lager, jedes Fach,
        Druckerstatus, Restzeit, fällige Wartung, Speicher und NAS-Kopie, z. B. für ein Dashboard oder „Licht rot, wenn Wartung fällig“.`,
          'home assistant mqtt sensor dashboard automation', '#settings?g=homeassistant'],
    ['Lager & Rollen', 'Wie übernehme ich meinen Bestand aus Excel oder Spoolman?',
      `<b>Einstellungen › Datensicherung &amp; Export › Import</b>: oben wählen, was importiert wird: Rollen, Ausgaben, Drucker oder Drucke (Historie).
        Am
        einfachsten <b>Vorlage herunterladen</b>, ausfüllen und wieder einlesen (Excel .xlsx oder CSV).
        Ein ungültiges Datum nennt die Vorschau mit Zeile und Wert. Bei Ausgaben und Drucken überspringt die App die Zeile, bei Rollen und Druckern bleibt das Feld leer.
        Aus Spoolman (CSV oder JSON, oder direkt über die Adresse im Heimnetz)
        und aus Bambuddy (CSV) geht der Export unverändert. In der Vorschau siehst du die Dubletten
        und ordnest die Spalten zu (* = Pflicht), dann anlegen. Erst Drucker, dann Ausgaben und Drucke importieren; die ordnen sich
        über den Druckernamen zu. Übersprungene Zeilen zeigt die App
        mit Zeilennummer und Grund, in der Vorschau und nach dem Einlesen.
        Die eigenen Exporte <b>Lager</b>, <b>Ausgaben</b> und <b>Drucke</b> liest du wieder ein; was du schon hast, zählt als Dublette.
        Die Tabellen aus <b>Alles als ZIP</b> liest die App nicht ein.
        Den letzten Import kannst du zurücknehmen. Projekte und Lagerorte,
        die er angelegt hat, verschwinden dann mit, wenn nichts anderes daran hängt.`,
      'import excel csv xlsx spoolman übernehmen bestand tabelle vorlage kosten drucker drucke historie',
          '#settings?g=backup&f=import-settings'],
    ['Lager & Rollen', 'Was ist der TD-Wert und wie nutze ich HueForge?',
      `Der <b>TD-Wert</b> (Transmission Distance) sagt, wie lichtdurchlässig ein Filament ist; HueForge braucht ihn für Farbbilder. Er steht im
        <b>Steckbrief</b> jeder Sorte; leer = Wert laut Hersteller (Filament Unger liefert ihn für alle Farben). <b>Einstellungen › Datensicherung &amp; Export › Für
        HueForge exportieren</b> gibt alle Sorten im Bestand mit Farbcode und TD-Wert als HueForge-Bibliothek (JSON) aus. In HueForge als Filament-Bibliothek
        einlesen. <b>TD-Werte aus HueForge</b> übernimmt dort gemessene Werte. Abschalten: <i>Einstellungen › Funktionen › HueForge</i>.`,
              'hueforge td wert transmission lichtdurchlässig farbbild lithophane', '#settings?g=backup&f=import-settings'],
    ['Drucker & Drucke', 'Kann ich den Drucker aus der App pausieren oder heizen?',
      'Ja, mit der <b>Live-Steuerung</b> (<i>Einstellungen › Funktionen</i>, Standard aus), <b>auf eigene Gefahr</b>: Die Befehle gehen direkt an den Drucker, für Schäden ' +
        'übernimmt Layerholm keine Haftung. Dann stehen auf der Drucker-Seite unter der Grafik <b>Pause</b>, <b>Fortsetzen</b>, <b>Abbrechen</b> und <b>Düse / ' +
          'Bett</b> heizen, für Bambu Lab, Klipper und OctoPrint; PrusaLink ohne Heizen. ' +
          'Pause, Fortsetzen und Abbrechen sind grau, wenn sie zum Stand des Druckers nicht passen. ' +
            'Beim Einschalten warnt die App; jeder Befehl fragt vorher nach und steht im Protokoll (<i>Mehr › Status &amp; Updates</i>), ' +
            'die App schickt nie selbst Befehle. Heizen nur, ' +
            'wenn du am Drucker bist: Die Heizung bleibt an, bis du 0 °C schickst oder druckst. Lehnt ein Bambu-Drucker den Befehl ab, obwohl der Zugangscode stimmt, ' +
              'schalte am Drucker den LAN-Modus mit Entwicklermodus ein.', 'steuerung pause abbrechen stop fortsetzen heizen düse bett vorheizen fernsteuern', '#printer'],
    ['Lager & Rollen', 'Wie zähle ich meine Leerspulen?',
      `<b>Lager › Leerspulen</b>: je Sorte (z. B. Bambu Lab Mehrweg-Spule) anlegen und die Anzahl eintragen, danach mit + und −. Wird eine Rolle aufgebraucht, zählt
        die passende Sorte selbst eins dazu. Sind mehr Refills im Lager oder auf dem Einkaufszettel als Spulen da, gibt es einen Hinweis.
        Wiegen deine Spulen verschieden, z. B. selbst gedruckte, leg je Art eine Sorte an und trag <i>Leere Spule wiegt (g)</i> ein. Ein Refill übernimmt das Gewicht.
        Nimmt die App die falsche Sorte, änderst du sie in der Rollenkarte unter <i>Auf Leerspule?</i>.`,
          'leerspule mehrweg refill zählen spule leer gewicht selbst gedruckt', '#empty-spools?f=em-add'],
    ['Lager & Rollen', 'Sehe ich, wie oft eine Rolle getrocknet wurde?',
      `Ja: Rollenkarte › <b>Trocknen</b>. Dort stehen alle Trocknungen mit Dauer, Temperatur und Gerät; neue lassen sich eintragen. Trocknet eine Mehrfarb-Einheit, trägt die
        App es ein.`, 'trocknen getrocknet protokoll wie oft feucht', '#stock'],
    ['Drucker & Drucke', 'Wie drucke ich eine geslicte Datei aus der Warteschlange, ohne neu zu slicen?',
      `Geslicte Datei (.gcode.3mf, .gcode, .bgcode) in der <b>Warteschlange</b> hochladen oder im Druckordner in den Ordner
        <b>Warteschlange</b> legen. Ist ein Drucker frei, <b>Im Slicer öffnen</b> tippen: Bambu Studio, OrcaSlicer oder PrusaSlicer (oben wählbar) holt die Datei
        fertig geslict, dort nur noch drucken bzw. an den Drucker senden. Ungeslicte Projekte vorher slicen und als „Geslicte Druckplatte exportieren“ speichern.`,
            'warteschlange geslict geslicte hochladen netzlaufwerk ordner slicer öffnen bambu studio orca prusaslicer senden ohne slicen', '#printer?t=queue'],
    ['Drucker & Drucke', 'Kann Layerholm eine Datei direkt an Klipper, OctoPrint oder PrusaLink schicken?',
      `Ja, aber <b>ab Werk ist das aus</b>: Du schaltest die Funktion „Datei direkt an Klipper, OctoPrint, PrusaLink senden“ unter <i>Einstellungen › Funktionen</i> ein, auf
        eigene Gefahr (die App warnt dabei). Danach gibt es in der <b>Warteschlange</b>, wenn der Drucker verbunden und frei ist und die Datei passt (.gcode,
        bei PrusaLink auch .bgcode), den Knopf
        <b>An … senden</b>. Vorher bestätigst du, dass das Druckbett frei ist; wählbar ist „gleich drucken“ oder „nur hochladen“. Bambu-Drucker gehen über „Im
        Slicer öffnen“ oder, mit der Funktion <b>Datei an Bambu senden und starten</b> (auf eigene Gefahr), ebenfalls über diesen Knopf.`,
            'senden drucker klipper octoprint prusalink hochladen starten warteschlange', '#printer?t=queue'],
    ['Drucker & Drucke', 'Wie sehe ich eine geslicte Datei Schicht für Schicht?',
      'Tippe bei der Datei auf <b>Schichten</b>: in der Warteschlange, in der Modell-Bibliothek oder im Druckarchiv. Du siehst eine Schicht von oben, mit den ' +
        'Farben der Filamente oder nach Art der Bahn. Der Regler wechselt die Schicht, zwei Finger oder das Mausrad zoomen. Die Ansicht prüft nichts. ' +
        'Mit echten Dateien aus den Slicern noch nicht erprobt.', 'schichtvorschau layer vorschau gcode bahnen stütze', '#printer?t=queue'],
    ['Drucker & Drucke', 'Kann ich ein Teil aus dem Druckarchiv wieder drucken?',
      `Liegt im Archiv eine <b>druckbare geslicte Datei</b>, steht dort <b>In die Warteschlange</b>. Bambu-Drucke kommen vollständig ins Archiv; bei Klipper,
        OctoPrint und PrusaLink nur, wenn der Druck aus der Warteschlange kam (vom Drucker selbst holt Layerholm nur eine verschlankte Kopie). Sonst steht dort „nur
        Vorschau-Kopie“.`,
          'archiv nachdrucken wieder drucken warteschlange geslict geslicte', '#archive?f=arch-list'],
    ['Drucker & Drucke', 'Wann ist meine Warteschlange fertig?',
      `Die <b>Warteschlange</b> rechnet aus den Slicer-Zeiten, wann jeder geplante Druck auf welchem Drucker ungefähr läuft, bevorzugt auf dem Drucker, der die
        Farben schon geladen hat. Oben steht, wann alles fertig wäre.`, 'warteschlange zeitplan fertig wann uhrzeit', '#printer?t=queue'],
    ['Drucker & Drucke', 'Kann Layerholm Modelle direkt von MakerWorld laden?',
      `Nicht automatisch: MakerWorld lässt das nur angemeldet im Browser zu und sperrt Programme aus. So geht es fast genauso schnell: auf MakerWorld das Profil für
        deinen Drucker wählen, die 3MF herunterladen und im Druckordner in den Ordner <b>Bibliothek</b> speichern (oder in der Bibliothek hochladen). Titel,
        Ersteller, Lizenz und Profil übernimmt Layerholm aus der Datei; das Modell steht als <b>NEU</b> da zum Einsortieren.`,
            'makerworld printables download herunterladen link automatisch laden', '#library'],
    ['Drucker & Drucke', 'Kann ich meine STL-Sammlung in Layerholm ablegen?',
      `Ja, in der <b>Modell-Bibliothek</b> (erst unter Einstellungen › Funktionen einschalten). Dateien hineinziehen, Vorschau und 3D-Ansicht kommen automatisch.
        Platz einplanen: für eine größere Sammlung die Festplatte des Rechners der App vergrößern.`, 'stl sammlung bibliothek modelle ablegen', '#library?f=lib-drop'],
    ['Lager & Rollen', 'Gibt es QR-Deckel für 3- und 5-kg-Spulen?',
      'Ja. Im Dialog <b>Lager › QR-Codes › Rollen-Deckel</b> das Nabenloch wählen: Ø 55 (1 kg, Polymaker 3 kg), Ø 63 (Sunlu 3 kg), Ø 32 (5-kg-Spulen) oder ein eigenes Maß. ' +
        'Die Hersteller weichen ab; im Zweifel das Loch mit dem Messschieber messen.', 'deckel nabenloch 3 kg 5 kg großspule loch durchmesser sunlu polymaker', '#stock?do=caps'],
    ['Drucker & Drucke', 'Kann die Wartung nach verdrucktem Filament fällig werden?',
      `Ja. Bei jeder Wartungsaufgabe gibt es neben Druckstunden und Tagen auch <b>kg Filament</b> und <b>Anzahl Drucke</b>. Beim Abhaken lassen sich Kosten
        eintragen; sie erscheinen bei den Kosten je Drucker.`, 'wartung kg filament drucke kosten intervall', '#maintenance?f=m-add'],
);
