<!--{div .md-only}-->

# Layerholm – Handbuch

Was hier steht: So benutzt du die App, Seite für Seite mit Bildern. Was woanders steht: Die ersten Schritte in [quickstart.md](quickstart.md), Installation und Einrichtung in [setup.md](setup.md), die Kurzvorstellung in [introduction.md](introduction.md).

<!--{/div}-->

<!-- ============ TITEL ============ -->

<!--{div .cover}-->

<!--{div .kicker tight}-->
Handbuch · Stand Dezember 2026
<!--{/div}-->

# Layerholm

<!--{div .sub tight}-->
So benutzt du die Werkstatt-App für 3D-Drucker: Filamentlager, Drucker und AMS live, Drucke und Kosten, Einkauf, Wartung, Druckwünsche von Freunden und auf Wunsch Rechnungen.<br><b>Du musst das nicht lesen.</b> Schlag nach, wenn du etwas suchst. Neu hier? Fang mit dem Heft „Schnellstart“ an.
<!--{/div}-->

<div class="feat">
    <span>Lager, Rollen, Zubehör</span><span>Drucker &amp; AMS live</span>
    <span>Drucke &amp; Kosten automatisch</span><span>Warteschlange &amp; Archiv</span>
    <span>Einkauf, Unterwegs, Ware einbuchen</span><span>Druckwünsche &amp; Gäste</span>
    <span>Wartung &amp; Reparaturen</span><span>Etiketten, QR &amp; NFC</span>
  </div>

<!--{div .artwork}-->

<img class="d" src="../booklets/images/desk-printer-h2c.jpg" alt="Layerholm am PC: Druckerseite mit Live-Ansicht">

<img class="m" src="../booklets/images/mob-ams-h2c.jpg" alt="Layerholm am Handy: Fächer der AMS">

<!--{/div}-->

<div class="foot"><span>Alle Beispieldaten sind erfunden. Installation und Einrichtung: eigenes Heft <b>„Installation und Einrichtung“</b>.</span><span>Beispiel-Werkstatt mit H2C und P1S</span></div>

<!--{/div}-->

<!-- ============ INHALT ============ -->

<!--{section .kap #contents}-->

## Inhalt

<!--TOC-->
- [1. Überblick und Bedienung](#1-überblick-und-bedienung)
- [2. Anmelden und Benutzer](#2-anmelden-und-benutzer)
- [3. Druckst du auch für andere?](#3-druckst-du-auch-für-andere)
- [4. Lager und Rollen](#4-lager-und-rollen)
- [5. Rolle, Steckbrief, Verbrauch](#5-rolle-steckbrief-verbrauch)
- [6. Kleinteile, Düsen, Druckplatten, Zubehör, fertige Teile](#6-kleinteile-düsen-druckplatten-zubehör-fertige-teile)
- [7. Drucker live, auch mehrere](#7-drucker-live-auch-mehrere)
- [8. AMS live](#8-ams-live)
- [9. Drucke erfassen und Verlauf](#9-drucke-erfassen-und-verlauf)
- [10. Druckordner, Warteschlange und Druckarchiv](#10-druckordner-warteschlange-und-druckarchiv)
- [11. Einkauf, Shop-Suche und Bestellvorschlag](#11-einkauf-shop-suche-und-bestellvorschlag)
- [12. Unterwegs und Ware einbuchen](#12-unterwegs-und-ware-einbuchen)
- [13. Modell-Bibliothek](#13-modell-bibliothek)
- [14. Druckwünsche von Freunden](#14-druckwünsche-von-freunden)
- [15. Projekte, Kosten und Auswertung](#15-projekte-kosten-und-auswertung)
- [16. Verkaufen: Kunden, Rechnungen, Mahnungen](#16-verkaufen-kunden-rechnungen-mahnungen)
- [17. Wartung, Reparaturen und Kaufbelege](#17-wartung-reparaturen-und-kaufbelege)
- [18. Etiketten, QR-Deckel, Fachschilder und NFC](#18-etiketten-qr-deckel-fachschilder-und-nfc)
- [19. Strom und Kosten](#19-strom-und-kosten)
- [20. Mehr: alle weiteren Seiten](#20-mehr-alle-weiteren-seiten)
- [21. Einstellungen](#21-einstellungen)
- [22. KI (optional)](#22-ki-optional)
- [23. Benachrichtigungen und Telegram-Bot](#23-benachrichtigungen-und-telegram-bot)
- [24. Sicherung, Papierkorb, Import und Export](#24-sicherung-papierkorb-import-und-export)
- [25. Hilfe in der App und häufige Fragen](#25-hilfe-in-der-app-und-häufige-fragen)
- [26. Waage selbst bauen](#26-waage-selbst-bauen)
- [27. Notfall: Datenpanne](#27-notfall-datenpanne)
- [Anhang. Geräte im Überblick](#anhang-geräte-im-überblick)
<!--/TOC-->

<!--{style="margin-top:9mm"}-->
### Das Beispiel in diesem Heft

Alle Bilder stammen aus einer Beispiel-Werkstatt mit erfundenen Daten: zwei verbundene Drucker, ein **Bambu Lab H2C** („H2C Werkbank“, mit zwei AMS 2 Pro, einem AMS HT und Filamentweiche) und ein **P1S** („P1S Keller“, mit einem AMS). Drei weitere Drucker sind als Beispiel angelegt und nicht eingerichtet. Dazu die Konten **Alex** (Admin), **Sam** (Werkstatt), **Familie** (Nur ansehen) und die Gäste **Anna** und **Ben**. Die Werkstatt nutzt „Ich verkaufe“, deshalb sind alle Bereiche zu sehen. Die Bilder zeigen die <span class="chip">PC</span>- und die <span class="chip m">Handy</span>-Ansicht in der Darstellung „Hell“.

<!--{div .glance}-->

<!--{div tight}-->
**Läuft im Heimnetz**Ein kleiner Container (z. B. Proxmox), ein NAS oder ein Rechner, der durchläuft. Kein Cloud-Konto nötig.
<!--{/div}-->

<!--{div tight}-->
**Liest mit, steuert nur auf Wunsch**Gedruckt wird wie gewohnt aus dem Slicer. Senden und Steuern nur mit eigener Funktion (Kapitel 7 und 10).
<!--{/div}-->

<!--{div tight}-->
**Wie eine App**Am Handy „Zum Startbildschirm hinzufügen“. Mit HTTPS startet Layerholm dann wie eine App.
<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Nur, was du brauchst:** Die erste Frage der Einrichtung, „Druckst du auch für andere?“, blendet passende Bereiche ein (Kapitel 3). Einzelne Funktionen schaltest du unter <span class="ui">Einstellungen › Funktionen</span> ein und aus. Was aus ist, verschwindet aus den Menüs; viele Funktionen sperrt auch der Server. Die Daten bleiben erhalten. Steht in diesem Heft etwas, das du in deiner App nicht siehst, ist die Funktion vermutlich aus.
<!--{/div}-->

<!--{.small}-->
Wie du Layerholm installierst, Drucker verbindest und Zugriff von unterwegs einrichtest, steht im Heft **„Installation und Einrichtung“**. Alle vier Hefte (Schnellstart, „Layerholm vorgestellt“, „Installation und Einrichtung“ und dieses Handbuch) findest du in der App unter *Mehr › Selten gebraucht › Handbuch &amp; PDFs*.

<!--{/section}-->

<!--{section .kap #k1}-->

<!--{div .keep}-->

## 1. Überblick und Bedienung

<!--{.lead}-->
Die App passt sich dem Gerät an. Beim ersten Öffnen fragt sie, was es ist (mit einem Vorschlag nach Bildschirmgröße); ändern unter *Einstellungen › Darstellung › Ansicht für dieses Gerät*. Jedes Gerät merkt sich seine eigene Wahl.

<table class="t">
    <tr><th style="width:26mm">Ansicht</th><th>So sieht es aus</th></tr>
    <tr><td><b>Handy</b></td><td>Reiter <b>unten</b>. Wird ein Fenster schmal, zeigt die App von selbst diese Leiste.</td></tr>
    <tr><td><b>Tablet</b></td><td>Schmale Symbolleiste <b>links</b> mit denselben Bereichen, mehr Platz für Listen.</td></tr>
    <tr><td><b>PC</b></td><td><b>Menü links</b> mit allen Bereichen (die Reiter der Leiste und alles aus <i>Mehr</i>), breiter Inhalt, das Lager in Spalten.</td></tr>
  </table>

Zusammengehörige Seiten liegen in jedem Bereich als **Reiter oben**. Die meisten Seiten erreichst du mit zwei bis drei Tipps. Rote Zahlen zeigen, dass dort etwas zu tun ist; am Reiter *Drucker* zählt die rote Zahl die Drucke, die du noch erfassen oder bewerten musst. Steht am Reiter *Drucker* eine Zahl, die nicht rot ist, zählt sie geplante Drucke. Die Kacheln unter *Mehr* tragen dieselbe Zahl wie ihr Reiter. Bereiche, deren Funktion unter *Einstellungen › Funktionen* aus ist, verschwinden. Führt ein Link in einen ausgeblendeten Teil der Einstellungen, zeigt die App den Schalter dafür.

**Zurück:** Die Zurück-Taste (auch die Wischgeste und die Maustaste) schließt zuerst ein offenes Fenster. Hast du darin etwas eingegeben, fragt die App vorher. Das Fenster mit dem Wiederherstellungscode schließt du nur über seinen Knopf.

**Tastatur:** Die Fächer der AMS-Zeichnung und die Einträge im Kalender erreichst du mit Tab und öffnest sie mit Enter oder Leertaste.

**Eigene Leiste:** Jeder Benutzer wählt bis zu fünf Bereiche und ihre Reihenfolge (Admins unter *Einstellungen › Darstellung › Leiste unten anpassen*, alle anderen unter *Einstellungen › Mein Konto*), z. B. Projekte, Tafel, Kalender oder Rechnungen statt AMS und Modelle. Werkstatt-Konten haben ab Werk eine eigene Leiste mit Werkstatt-Tablet (wenn eingeschaltet), Tafel, Kalender, Drucker und AMS. *Mehr* bleibt immer der letzte Reiter und enthält alles Übrige; rote Zahlen von Bereichen, die nicht in der Leiste stehen, zählt *Mehr* zusammen. Die Wahl gilt für dein Konto auf allen Geräten (am PC: oben im Menü). Die Modell-Bibliothek ist ab Werk aus, dann hat die Standard-Leiste vier Bereiche plus *Mehr*. Mit Modell-Bibliothek sieht sie so aus:

<div class="tabs"><span><i>●</i>Lager</span><span><i>●</i>AMS</span><span><i>●</i>Drucker</span><span><i>●</i>Einkauf</span><span><i>●</i>Modelle</span><span><i>●</i>Mehr</span></div>

<table class="t">
    <tr><th style="width:26mm">Bereich</th><th>Was dort passiert</th></tr>
    <tr><td><b>Lager</b></td><td>Oben: <i>Rollen</i> · <i>Kleinteile</i> · <i>Düsen &amp; Hotends</i> · <i>Druckplatten</i> · <i>Leerspulen</i> · <i>Zubehör</i>, mit eingeschalteter Funktion auch <i>Fertige Teile</i>. Alle Rollen mit Rest, Ort und Zustand; Rolle antippen = alles zur Rolle.</td></tr>
    <tr><td><b>AMS</b></td><td>Was in welchem Fach steckt. Ohne Bambu-Drucker oder mit mehreren Marken steht in den Texten „Mehrfarb-Einheit“, der Reiter heißt dann <i>AMS/CFS</i>. Hast du nur Drucker mit einer Spule, heißt er <i>Fächer</i>, nur mit Creality <i>CFS</i>. <i>Live</i> zeigt, was der Drucker meldet (mit Grafik und K-Wert), <i>Liste</i> die Belegung laut App.</td></tr>
    <tr><td><b>Drucker</b></td><td>Oben: <i>Drucker</i> (live) · <i>Druck erfassen</i> (Drucke vom Drucker und selbst erfassen) · <i>Verlauf</i> · <i>Warteschlange</i> mit benötigtem Material.</td></tr>
    <tr><td><b>Einkauf</b></td><td>Oben: <i>Einkaufsliste</i> (Einkaufszettel und Wunschzettel) · <i>Unterwegs</i> (bestellt, noch nicht da) · <i>Ware einbuchen</i> · <i>Bestellmail</i>.</td></tr>
    <tr><td><b>Modelle</b></td><td>Oben: <i>Modelle</i> (Bibliothek mit 3D-Ansicht) · <i>Druckwünsche</i> · <i>Gäste</i> (nur Admins) · <i>Druckarchiv</i>.</td></tr>
    <tr><td><b>Mehr</b></td><td>Oben vier feste Knöpfe: <i>Einstellungen</i>, <i>Status &amp; Updates</i>, <i>Hilfe</i>, <i>Problem melden</i> (am PC unten in der Leiste). Darunter Kacheln in Gruppen: <b>Heute:</b> Wartet auf dich, Startübersicht · <b>Drucken:</b> Druckwünsche, Gäste, Tafel &amp; Kalender, Wartung &amp; Reparaturen · <b>Lager:</b> Sorten &amp; Farben, Etiketten &amp; QR-Deckel, Inventur &amp; Luftfeuchte, Lager-Werkzeuge · <b>Geld:</b> Preis ausrechnen, Rechnungen &amp; Mahnungen, Kunden, Unkostenbeiträge, Auswertung · <b>Bildschirme:</b> Werkstatt-Tablet, Wandanzeige, Schmales Fenster · <b>Selten gebraucht</b> (zugeklappt): Daten übernehmen, Handbuch &amp; PDFs, Maßstab, Waage selbst bauen, Papierkorb. Du siehst nur, was eingeschaltet ist und was dein Konto darf. Kapitel 20.</td></tr>
  </table>

<!--{/div}-->

Oben rechts: **?** öffnet die Hilfe zur aktuellen Seite (mit Suche und häufigen Fragen), der **Funkwellen-Knopf** (NFC) liest NFC-/RFID-Chips (Funktion „NFC-Aufkleber“, Chrome auf Android über HTTPS), der **Scan-Knopf** (⌖) liest QR-Codes auf Rollen, Deckeln und Regalfächern und öffnet direkt die passende Rolle oder das Fach. Der **Käfer-Knopf** öffnet *Fehler melden* mit der Seite, auf der du gerade bist (Kapitel 21).

<!--{div .cols}-->

<!--{div}-->

### Am PC

- Öffne die Adresse im Browser (Chrome, Edge, Firefox).
- Die Seiten sind zentriert und gut lesbar, Dialoge öffnen sich als Fenster in der Mitte.
- Ideal zum Einbuchen von Ware, für Einstellungen, Auswertungen und Bestellmails.

<!--{/div}-->

<!--{div}-->

### Am Handy

- Adresse öffnen und **Zum Startbildschirm hinzufügen** (Android: Menü ⋮, iPhone: Teilen-Symbol).
- Dialoge kommen von unten. Ideal in der Werkstatt: Rolle scannen, wiegen, ins AMS legen, Druck bewerten.
- Von unterwegs geht es über einen VPN-Zugang ins Heimnetz (z. B. WireGuard an der FRITZ!Box).

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Darstellung:** Hell, Dunkel, automatisch oder nach Uhrzeit, dazu Stile wie Layerholm (Petrol und Sand, Vorgabe bei neuen Installationen), Klassisch, Glas, Windows 11, Werkstatt (große Knöpfe), Kompakt, Hoher Kontrast, Papier, Nachtmodus Rot, Android- und Mac-ähnlich und eine eigene Akzentfarbe. Das stellen Admins je Gerät ein (<span class="ui">Einstellungen › Darstellung</span>); ein eigenes Hintergrundbild gilt für alle Geräte. Willst du es auf einem Gerät nicht sehen, setz dort *auf diesem Gerät nicht anzeigen*. Bei *Drucker &amp; Mehrfarb-Einheiten live* wählst du *Mit Grafiken* oder *Bisherige Ansicht*. Die Bilder in diesem Heft zeigen die Darstellung „Hell“.
<!--{/div}-->

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-more.jpg" alt="Bildschirmfoto (PC): Menü links mit allen Bereichen, rechts die Kacheln unter Mehr"><figcaption><span class="chip">PC</span>Menü links mit allen Bereichen, rechts die Kacheln unter <i>Mehr</i></figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-more.jpg" alt="Bildschirmfoto (Handy): Mehr mit Suche"><figcaption><span class="chip m">Handy</span>Mehr mit Suche</figcaption></figure>

<!--{/div}-->

<!--{div .keep}-->

### Wartet auf dich

Unter *Mehr › Wartet auf dich* steht, was gerade etwas von dir braucht: pausierte oder fertige Drucke, Rollen ohne Platz, Wartung, Druckwünsche, Nachbestellungen, verliehene Rollen, feuchte Lagerorte, Mahnungen und eine fehlgeschlagene Sicherungskopie. Mit den passenden Funktionen kommen fertige Sachen zum Abholen, fehlende Teile, überschrittene Liefertermine und offene Defekte dazu. Dringendes steht oben. Darunter steht je Art ein Abschnitt mit eigenem Zeichen, etwa Wünsche, Termine oder Wartung, das Älteste zuerst. Tippe auf einen Satz, und du landest an der Stelle. Abhaken musst du nichts: Erledigtes verschwindet. Mit **Später erinnern** blendest du einen Punkt für einen Tag aus, außer bei einem pausierten Druck. Jedes Konto sieht nur, was es erledigen darf. Die Liste schickt keine Nachrichten. Die Funktion ist ab Werk an (*Einstellungen › Funktionen*).

### Startübersicht

Die **Startübersicht** ist dein Dashboard. Sie zeigt Kacheln mit dem, was gerade wichtig ist: **Wartet auf dich**, **Drucker** (Stand und Restzeit), **Rollen fast leer**, **Nachbestellen**, **Wartung**, **Druckwünsche**, **Termine** (heute und diese Woche), **Warteschlange**, **Lager** (Rollen, Restmaterial, Wert), **Trockenbox** (Luftfeuchte), **Waage** (letzte Messungen), **Letzter Druck** und die Kachel *Was kostet das?*. Eine Kachel erscheint nur, wenn ihre Funktion unter *Einstellungen › Funktionen* eingeschaltet ist und dein Konto die zugehörige Seite sehen darf. Mit „Nur ansehen“ siehst du nicht mehr als dort. Die Zahlen kommen aus dem, was Layerholm schon weiß; für die Kacheln fragt die App keinen Drucker zusätzlich ab. Nennt *Wartet auf dich* schon alle Wünsche, Wartungen oder Nachbestellungen, entfällt die eigene Kachel dazu.

Mit *Kacheln anpassen* wählst du, welche Kacheln du siehst, und schiebst sie mit den Pfeilen nach oben oder unten. Das geht auch mit der Tastatur. Die Wahl gilt nur für dein Konto, auf allen Geräten. Am Handy stehen die Kacheln untereinander, am PC in mehreren Spalten. Du findest die Seite unter *Mehr › Drucken*. Willst du sie gleich beim Öffnen sehen, wähle sie als Startseite (unten).

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-overview.jpg" alt="Bildschirmfoto (PC): Startübersicht"><figcaption><span class="chip">PC</span>Startübersicht</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-overview.jpg" alt="Bildschirmfoto (Handy): Startübersicht"><figcaption><span class="chip m">Handy</span>Startübersicht</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Eigene Startseite und App-Schnellzugriffe

- **Meine Startseite** (*Einstellungen › Konto &amp; Benutzer*, ohne Admin-Rechte *Mein Konto*): welche Seite beim Öffnen kommt, z. B. Lager, Startübersicht oder Drucker; je Benutzer, auf allen Geräten. Ist das Werkstatt-Tablet eingeschaltet (ab Werk aus), starten Werkstatt-Konten ohne eigene Wahl dort. Links aus Benachrichtigungen öffnen weiter die passende Seite.
- **Schnellzugriffe:** Ist Layerholm als App installiert, das Symbol auf dem Startbildschirm lange drücken, *Lager*, *Drucker*, *Druck erfassen*, *Warteschlange*.

<div class="tip"><b>Dein erster Tag mit Layerholm</b>
    <ol style="padding-left:5mm;margin:1mm 0 0">
      <li>Rollen erfassen: <i>Lager › + Ware einbuchen</i> (mehrere Rollen mit Preis) oder eine Bestellmail einlesen (Kapitel 12).</li>
      <li>Rollen ins AMS legen: Rolle antippen › <i>Ins AMS legen</i> (Kapitel 5 und 8).</li>
      <li>Drucke wie gewohnt. Die App bucht Filament, Zeit und Strom selbst (Kapitel 9).</li>
      <li>Den fertigen Druck bewerten: Gut, Mängel, Teilweise oder Fehldruck.</li>
      <li>Auf der <i>Startübersicht</i> sehen, was bald fehlt.</li>
    </ol></div>

Hast du in einem Fenster etwas eingetragen und drückst Esc oder gehst zurück, fragt die App nach, bevor sie es schließt.

<div class="tip"><b>Die Tour</b><br>Nach der Einrichtung fragt die App: „Soll ich dir die App kurz zeigen?“. Tippst du auf <i>Später</i>, fragt sie an einem anderen Tag noch einmal. Die Tour zeigt in wenigen Schritten die wichtigsten Seiten und ändert nichts. <i>Beenden</i> oder die Taste Esc schließt sie. Neu startest du sie unter <i>Mehr › Hilfe › Tour starten</i>.</div>

<figure class="desk"><img src="../booklets/images/desk-tour.jpg" alt="Bildschirmfoto (PC): Die Tour erklärt das Lager" style="max-height:50mm"><figcaption><span class="chip">PC</span>Die Tour, Schritt 1 von 7</figcaption></figure>

<!--{div .tip .warn tight}-->
**Wie gut erprobt:** Der Autor nutzt Layerholm seit November täglich mit einem Bambu Lab H2C. Rechnungen, Mahnungen, Kunden, Modellbibliothek, Webhooks und API-Schlüssel laufen bisher nur in automatischen Tests, noch nicht im echten Betrieb. Dasselbe gilt für die neuen Funktionen dieser Version, etwa Fertige Teile, Auftragszettel und „Wartet auf dich“. Ein Webhook ruft eine Adresse auf, wenn etwas passiert; ein API-Schlüssel ist ein Zugang für andere Programme. Die App auf dem iPhone ist nicht erprobt, außer Nachrichten und Links im Gast-Zugang.
<!--{/div}-->

**Wenn zwei Geräte dasselbe bearbeiten:** Beim Speichern schickt die App nur die Felder, die du geändert hast. Hat inzwischen jemand anderes dasselbe Feld geändert, zeigt sie beide Werte und fragt, ob du überschreiben willst. Läuft deine Anmeldung ab, während ein Fenster offen ist, meldest du dich darüber neu an und speicherst im selben Fenster.

<!--{/section}-->

<!--{section .kap #k2}-->

<!--{div .keep}-->

## 2. Anmelden und Benutzer

<!--{.lead}-->
Layerholm ist mit Name und Passwort geschützt. Jedes Gerät meldet sich einmal an und bleibt dann ein Jahr angemeldet.

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-login.jpg" alt="Bildschirmfoto (PC): Anmeldung im Browser" style="object-view-box: inset(18% 10% 20% 10%)"><figcaption><span class="chip">PC</span>Anmeldung im Browser</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-login.jpg" alt="Bildschirmfoto (Handy): Anmeldung" style="object-view-box: inset(23% 0 20% 0)"><figcaption><span class="chip m">Handy</span>Anmeldung</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Erster Start

Bei einer neuen Installation gibst du zuerst den **Einrichtungscode** ein. Er steht am Ende der Installation, im Protokoll der App oder in der Datei `setup-code.txt` im Datenordner. Rät ein Gerät den Code falsch, sperrt es nur sich selbst; dein Gerät mit dem richtigen Code kommt weiter hinein. Eine zusätzliche Grenze für alle Adressen zusammen hebt sich nach höchstens zehn Minuten von selbst auf; ein Neustart von Layerholm hebt sie sofort auf. Der Code selbst bleibt über Neustarts gleich und verschwindet, sobald das erste Konto angelegt ist. Ohne Code legst du weder ein Konto an noch spielst du Daten ein.

Danach legst du ein **Admin-Konto** an (Name und Passwort, mindestens 8 Zeichen). Dann führt ein kurzer **Einrichtungsassistent** in fünf Schritten durch: *Was möchtest du nutzen?* („Druckst du auch für andere?“, Kapitel 3), *Drucker verbinden* (im Netz suchen oder von Hand eintragen), *Aufs Handy holen* (QR-Code), die *Sicherung* (auf Wunsch mit Passwort verschlüsselt) und *Erste Rolle*. Im letzten Schritt kannst du auch Beispieldaten laden. Die Suche nach neuen Versionen ist dort angehakt, du kannst sie abwählen. Danach folgen der gewählte Drucker und die erste Rolle samt Lagerort. Schritt für Schritt im Heft „Installation und Einrichtung“, Kapitel 6.

### Rollen

<table class="t">
    <tr><th style="width:30mm">Rolle</th><th>Darf</th></tr>
    <tr><td><b>Admin</b></td><td>Alles, auch Einstellungen, Benutzer und Datensicherung.</td></tr>
    <tr><td><b>Werkstatt</b></td><td>Lager, Drucke, Einkauf, Ware einbuchen und Unterwegs; beim Verkaufen auch Kunden, Rechnungen ausstellen und Zahlungen buchen. Keine Einstellungen (auch keine Drucker anlegen), keine Benutzer, keine Sicherungen. Protokoll und Unkostenbeiträge sieht nur ein Admin. Nur ein Admin storniert, schreibt Gutschriften, nimmt Zahlungen zurück, ändert Kaufbelege, leert den Papierkorb, importiert und räumt Dateien auf. Auch die E-Mail-Adresse und die Art eines Kunden ändert nur ein Admin, bei Firmen, Vereinen und Behörden dazu Name und Anschrift.</td></tr>
    <tr><td><b>Nur ansehen</b></td><td>Sieht Lager, Drucker und Drucke, ändert nichts. Kunden, Rechnungen, Buchhaltung, Verkaufspreise, Kalkulation, Exporte und Bankangaben bleiben verborgen, ebenso Adressen, Seriennummern und Kamera-Adressen der Drucker und die Namen hinter Rollen und Drucken („für wen“, „verliehen an“). Statt des Titels eines Druckwunschs sieht sie „Druckwunsch 12“. Namen von Projekten, die aus einem angenommenen Wunsch entstanden sind, bleiben. Was du laut Ware einbuchen, Unterwegs und Ausgaben bezahlt hast, sieht diese Rolle auch nicht; Material- und Druckkosten sind sichtbar. Gut für Familie oder Kollegen, die nur schauen wollen, was gerade druckt.</td></tr>
    <tr><td><b>Gast</b></td><td>Kein Konto der App. Gäste laufen allein über den Gast-Zugang (Kapitel 14): eigene Druckwünsche mit Nachrichten, neuer Wunsch mit Foto und Datei, eigenes Konto dort. In der Benutzerverwaltung gibt es die Rolle nicht.</td></tr>
  </table>

Benutzer anlegen und Passwörter ändern: <span class="ui">Einstellungen › Konto &amp; Benutzer</span> (Bild in Kapitel 21). Löschst du einen Benutzer, steht an Notizzetteln, Druckersperren, Reparaturen, Auftragszetteln und Reset-Links „gelöschtes Konto“ statt seines Namens, auch im Papierkorb. Im Protokoll bleibt der Name bis zu 90 Tage, auf Mahnungen und in alten Sicherungen länger. Änderst du dein Passwort, werden deine anderen Geräte abgemeldet. Ein Admin kann jedem Benutzer ein neues Passwort setzen. Nach fünf falschen Passwörtern wartet die Anmeldung (erst 1 Minute, dann länger); im Heimnetz zählt das je Konto und Adresse, damit ein Fehlversuchs-Sturm nicht alle aussperrt. Von außen zählt die App je Adresse und je Konto. Auch ein richtiges Passwort ohne Zwei-Faktor zählt dort als Fehlversuch und steht im Protokoll. Für Admins empfohlen: die **Zwei-Faktor-Anmeldung** mit einer Authenticator-App (gleiche Stelle).

<!--{div .tip tight}-->
**Ohne Benutzer-Anmeldung** arbeiten der Telegram-Bot, Waage und Chip-Leser (diese beiden mit eigenem Geräteschlüssel) sowie der Stand-Link eines Projekts und, falls freigegeben, die Spoolman-Schnittstelle, die Messwerte für Prometheus und der Zugang für KI-Assistenten (MCP, eine genormte Schnittstelle). QR- und NFC-Links öffnen die App; bist du nicht angemeldet, fragt sie zuerst danach.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k3}-->

<!--{div .keep}-->

## 3. Druckst du auch für andere?

<!--{.lead}-->
Die erste Frage der Einrichtung, und jederzeit änderbar unter <span class="ui">Einstellungen › Drucken für andere</span>. Je nach Antwort blendet die App die passenden Bereiche ein oder aus. Deine Daten bleiben dabei immer erhalten.

<!--{/div}-->

<table class="t">
    <tr><th style="width:42mm">Auswahl</th><th>Was du bekommst</th></tr>
    <tr><td><b>Nur für mich</b><br><span class="small">vorausgewählt</span></td><td>Lager, Filament, Drucker, Drucke, Kosten je Projekt, Schnell rechnen, Für ein Projekt („Kosten je Stück“), Tafel und Kalender, die <i>Startübersicht</i>. Keine Rechnungen und Kunden, keine Marge, keine Mehrwertsteuer, keine Verkaufswörter.</td></tr>
    <tr><td><b>Für Freunde und Bekannte</b></td><td>Alles davon und dazu: <b>Druckwünsche</b> mit Gästen über den Gast-Zugang (Kapitel 14), <b>Was kostet das?</b> (Kapitel 15), den <b>Unkostenbeitrag</b> als Notiz, „Für wen“, den <b>Stand-Link</b> für ein Projekt, <b>Verbrauch je Person</b> (Kapitel 9) und den <b>Fortschritt</b> am Projekt (offen → gedruckt → übergeben).</td></tr>
    <tr><td><b>Ich verkaufe</b></td><td>Alles davon und dazu Kunden mit Kundenart, Angebote, Rechnungen, Storno, Gutschrift, Mahnungen, Marge (<i>Mehr › Geld</i>, Kapitel 16) und Einnahmen/Ausgaben im Jahr (Export).</td></tr>
  </table>

<!--{div .pair .short style="--qh:85mm"}-->

<figure class="desk"><img src="../booklets/images/desk-set-other.jpg" alt="Bildschirmfoto (PC): Einstellungen › Drucken für andere"><figcaption><span class="chip">PC</span>Einstellungen › Drucken für andere</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-set-other.jpg" alt="Bildschirmfoto (Handy): Drucken für andere"><figcaption><span class="chip m">Handy</span>Drucken für andere</figcaption></figure>

<!--{/div}-->

- **Einzeln anpassen:** Jede Funktion bleibt unter <span class="ui">Einstellungen › Funktionen</span> einzeln schaltbar. Weicht deine Wahl von der Vorgabe ab, steht bei der Auswahl „angepasst“.
- Wählst du zum ersten Mal „Ich verkaufe“, bestätigst du einmal einen Haftungshinweis. Die Autoren stellen Layerholm privat bereit: kostenlos, ohne Spenden, Werbung, bezahlten Support und Datenerhebung. Nutzt du es gewerblich, tust du das auf eigenes Risiko; für Rechnungen, Steuern, Datenschutz und die verkauften Teile bist allein du verantwortlich. Das ist keine Rechtsberatung und keine Zusage, dass damit jede Haftung ausgeschlossen ist. Der ganze Text steht in [docs/legal/DISCLAIMER.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md).
- Dann fragt die App nach deinem Steuersatz: **19 %**, **7 %**, **Kleinunternehmer ohne Umsatzsteuer** oder **eigener Satz** (1 bis 100). Vorgewählt ist nichts, ohne Antwort bleibt es bei deiner alten Wahl. Du änderst den Satz unter <span class="ui">Einstellungen › Preise für die Berechnung</span> („MwSt. in der Kalkulation“), den Haken für Kleinunternehmer unter <span class="ui">Einstellungen › Rechnungen &amp; Angebote</span>. Bist du unsicher, frag deine Steuerberatung. Mit dem Haken „Kleinunternehmer“ rechnet die App mit 0 % und blendet die Felder für den Steuersatz aus. Einen gespeicherten Satz behält sie für später. Hast du schon einen Satz oder „Kleinunternehmer“ eingestellt, fragt die App nicht.
- Danach fragt die App: **Erst testen** (vorausgewählt) oder **Gleich richtig starten** (Kapitel 16, „Testmodus“).
- **Weniger wählen löscht nichts.** Es verschwinden nur Seiten und Knöpfe zum Anlegen. Alte Rechnungen bleiben lesbar; offene Rechnungen kann ein Admin weiter als bezahlt buchen und mahnen, unter *Drucken für andere* steht, wie viele noch offen sind. Neue Rechnungen, Storno und Gutschrift gehen dann nicht.
- Unter *Drucken für andere* stehen auch der **Name deiner Werkstatt** (so erscheinst du bei deinen Gästen), der **Kontakt für Datenschutzfragen** und die Material-Hilfe für Wünsche (Kapitel 14). Admins finden dort auch **Datenschutz: Namen in Freitexten**: Die Suche zeigt, wo ein Name in den Freitexten der App steht, zum Beispiel in „für wen“, Notizen, Drucknamen, Projekten und der Warteschlange. Tippst du `ENTFERNEN` ein, entfernt sie ihn dort. Dateinamen, Lagerorte, Geräte, Kunden, Druckwünsche und den Papierkorb zeigt sie nur an. Rechnungen durchsucht sie nicht, sie bleiben unverändert.

<!--{div .tip .warn tight}-->
**Verkaufen verlangt mehr als eine Einstellung:** Druckst du regelmäßig für Geld, brauchst du je nach Fall ein Gewerbe und musst Steuer- und Aufbewahrungspflichten beachten. Achte auch auf die Lizenz der Modelle: Viele Dateien von MakerWorld, Printables &amp; Co. dürfen nur privat gedruckt werden, ob du ein Modell verkaufen darfst, steht auf der Modellseite. Die App hilft beim Ordnen, ersetzt aber keine Steuer- oder Rechtsberatung.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k4}-->

<!--{div .keep}-->

## 4. Lager und Rollen

<!--{.lead}-->
Das Lager ist die Startseite. Hier steht jede Rolle mit Farbe, Hersteller, Material, Rest in Gramm und dem Ort: ein Regalfach oder ein AMS-Fach an einem bestimmten Drucker.

<!--{div .pair}-->

<figure class="desk tall"><img src="../booklets/images/desk-stock.jpg" alt="Bildschirmfoto (PC): Lager mit Filter, Hinweisen und Sortenliste"><figcaption><span class="chip">PC</span>Lager mit Filter, Hinweisen und Sortenliste</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-stock.jpg" alt="Bildschirmfoto (Handy): Lager"><figcaption><span class="chip m">Handy</span>gleiche Seite, untereinander</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Oben auf der Seite

- **+ Ware einbuchen**: eine ganze Bestellung buchen (Kapitel 12). **+ Einzelne Rolle** legt eine Rolle ohne Bestellung an. Das Fenster zeigt zuerst Hersteller, Material, Farbe, Gewicht, Lagerort und Restgewicht. Der Rest steht unter **Mehr Angaben**. Als Gewicht tippst du 50 g, 0,25, 0,5, 0,75, 1, 2, 3 oder 5 kg an oder gibst die Zahl ein. Bis 50 g setzt die App den Haken „Probe“. Trägst du einen Rest ein und fehlen mehr als 5 % und mehr als 20 g (bei Proben mehr als 5 g), gilt die Rolle als angebrochen.
- **Werkzeuge ▾** klappt die übrigen Knöpfe auf: *Inventur*, *Platz*, *QR-Codes*, *Farbmischer*, *Auswählen* und, falls eingeschaltet, *Schmales Fenster öffnen*.
- **Inventur** (auch *Mehr › Inventur &amp; Luftfeuchte*): Fach scannen oder Lagerort antippen, dann je Rolle den Strichcode vom Karton (EAN oder Händler-Etikett) oder den QR-Deckel scannen oder in der Liste abhaken. Kennt die App einen Strichcode noch nicht, fragt sie einmal nach der Sorte und merkt ihn sich. Jeder Scan hakt eine Rolle dieser Sorte im Fach ab, ungeöffnete zuerst. Liegen mehr da als erwartet, buchst du eine Rolle von woanders hierher um oder als neue Rolle nach. Fotografiere den Strichcode so, dass er etwa die halbe Bildbreite füllt, gerade, scharf und ohne Spiegeln; erkennt die App nichts, meldet sie „Kein Code erkannt“. Außerhalb der Inventur zeigt ein gescannter Karton im Lager alle Rollen dieser Sorte. Mit **Mehrere Fotos auf einmal auswerten** fotografierst du erst alle Rollen und wertest die Fotos in einem Zug aus; am Ende steht eine Zusammenfassung („7 von 10 Fotos erkannt. Nicht erkannt: …“). Hast du eine Rolle nach dem Abgleich umgelagert, eingelegt, geleert oder gelöscht, lässt *Inventur abschließen* sie in Ruhe und nennt die Zahl. Du kannst jedes Etikett der App scannen: Deckel und Rollen-Etikett haken die Rolle ab. Bei einem Sorten-, Druck- oder Kleinteil-Etikett sagt dir die App, was du stattdessen scannst. Benennst du den Lagerort während der Inventur um, geht sie mit. Löschst du ihn, brichst du die Inventur ab.
- **Platz**: Belegung der Lagerorte.
- **QR-Codes**: QR-Deckel und Fachschilder als 3MF zum Drucken.
- Zähler: Rollen da, neu (verpackt) und angebrochen, dazu Proben und Refills, wenn du welche hast.

<!--{/div}-->

<!--{div}-->

### Hinweise und Filter

- **Mindestbestand**: „1 Sorte unter Mindestbestand“ mit Knopf *anzeigen*.
- **Trocknen und Folie:** Beim Hinweis „2 offene Rollen sollten getrocknet werden“ zeigt *anzeigen* dir die Rollen. Bei neuen Rollen ohne Angabe fragt ein Hinweis „noch eingeschweißt?“, mit *auf einmal festlegen* antwortest du für alle zusammen.
- Filter: Alle da, Neu, Angebrochen, Verbraucht, Proben, Alle; Suche nach Farbe, Hersteller, Material; Auswahl nach Material und Lagerort. Ein zweiter Tipp auf die aktive Kachel oder den aktiven Filter-Knopf hebt den Filter wieder auf (in den meisten Listen).
- **Farbe** (Funktion „Rolle per Farbe suchen“): Wähle eine Farbe. Über der Liste stehen die Rollen mit der ähnlichsten Farbe, schon beim Ziehen des Farbwählers. *Farbe ✕* hebt den Farbfilter auf, *✕ Alle Filter löschen* setzt alle Filter zurück.
- **⚠ Profil fehlt** (Funktion „Auf fehlende Slicer-Profile hinweisen“, sobald Filamentprofile eingespielt sind): Sorten ohne Profil tragen „kein Profil“ oder „Profil fehlt für Düse 0,2“, dazu gibt es einen Filter. Nach dem Einspielen schlägt das Fenster *Profile zuordnen* passende Profile zum Anhaken vor.
- **Waagen-Zeichen** an einer Sorte: Wiege die Rolle, denn laut App war sie leer, der Drucker zog aber weiter Filament.
- Rollen im AMS zeigen den Drucker und das Fach, z. B. „AMS (Sunlu) · Fach 3“.
- **Ladenhüter**: angebrochene Rollen, die du lange nicht benutzt hast, ab Werk seit 90 Tagen. Die Zahl (mindestens 14) stellst du unter <span class="ui">Einstellungen › Preise für die Berechnung › Trocknen</span> ein; die Meldung dazu kommt montags um 10 Uhr.
- **Gramm statt Kilo:** Unter 1 kg zeigt die App Gramm. Bei kleinen Rollen meldet sie „fast leer“ erst, wenn höchstens ein Viertel übrig ist (bei 50 g also 12 g).
- **Material-Merkmale** (Funktion „Material-Merkmale als Filter“): Filter nach Carbon/Glasfaser, matt, Seide, schnell, leuchtend, transparent, mehrfarbig, 2,85 mm und TPU-Härte. Die App liest die Merkmale aus Material, Farbe, Hersteller und Notiz.
- **Teilrollen zusammenführen:** Hat eine Sorte mehrere angebrochene Rollen, weist die Seite darauf hin. Spulst du die Reste auf eine Rolle um, bucht die App den Rest auf diese und die anderen als leer. Verliehene Rollen fehlen dabei, bis sie zurück sind.
- **Eigene Zusatzfelder** (Funktion „Eigene Zusatzfelder“): Unter *Einstellungen › Lager* legst du eigene Felder für Rollen und Sorten fest. Sie stehen im Formular, auf der Rollenkarte und in der Suche.
- **Große Rollen** (3 kg, 5 kg): Trage das Rollengewicht ein. Rest, Kosten pro Gramm und Leerspule rechnen damit. Ins AMS passen sie nicht, die App fragt nach.
- **Proben (bis 50 g):** Sie kommen ohne Spule, die Waage zeigt direkt das Filament. Brichst du eine Probe an oder legst sie ins AMS, fragt die App: **Liegt die Probe auf einer Leerspule?** Mit *Ja* nimmt sie eine Spule aus dem Leerspulen-Lager und rechnet deren Gewicht ab; im Fenster trägst du das Gewicht der leeren Spule ein („Leere Spule wiegt (g)“). Ist die Probe verbraucht, kommt die Spule zurück. Mit *Später* bleibt an der Rolle der Knopf *Auf Spule?*. Ändern kannst du die Antwort in der Rollenkarte. Beim Drucken schlägt die App eine Probe erst vor, wenn keine andere passende Rolle da ist, außer der Drucker meldet ihr Fach. In €/kg zählen Proben nicht mit.

<!--{/div}-->

<!--{/div}-->

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-sample-reel.jpg" alt="Bildschirmfoto (PC): Frage bei einer 50-g-Probe: Liegt sie auf einer Leerspule?"><figcaption><span class="chip">PC</span>Frage bei einer 50-g-Probe: Liegt sie auf einer Leerspule?</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-sample-reel.jpg" alt="Bildschirmfoto (Handy): Frage nach der Leerspule bei einer 50-g-Probe"><figcaption><span class="chip m">Handy</span>gleiche Frage</figcaption></figure>

<!--{/div}-->

<!--{div .tip tight}-->
**Neue Rolle schnell anlegen:** Beim Anlegen „Aus Filament-Datenbank übernehmen“ antippen und z. B. *polymaker asa schwarz* eingeben. Die App füllt Hersteller, Material, Farbe, Farbcode, Gewicht und Leerspulen-Gewicht aus (Quelle: SpoolmanDB). Deutsche Farbwörter wie *schwarz* versteht die Suche. Sobald Hersteller und Material im Formular stehen, sucht die App selbst und klappt Vorschläge auf; übernommen wird nur, was du antippst. Die Liste lädt sie erst beim ersten Gebrauch und erneuert sie danach wöchentlich. Passende eigene Slicer-Profile stehen in derselben Suche als „Eigenes Profil“.
<!--{/div}-->

<!--{div .cols}-->

<!--{div .tip tight}-->
**Getestete Hersteller:** Bisher im Einsatz und geprüft (Leerspulen-Gewicht, Bestellmail, Preisabfrage) sind **Bambu Lab**, **Sunlu**, **Filament Unger** und **Polymaker**, einzeln auch SainSmart. Andere Hersteller funktionieren genauso. Kennt die App das Leergewicht der Spule (Vorgabe oder Datenbank), schlägt sie es vor, sonst wiegst du die leere Spule einmal selbst.
<!--{/div}-->

<!--{div .tip tight}-->
**Rolle ohne Deckel und ohne Etikett:** Tippe bei der Inventur ihre Nummer ins Feld „Nummer eintippen“, z. B. `105`. Sie steht in der Liste neben „Nr.“. Hast du dieselbe Zahl als Kartonnummer gemerkt, schreib `#105`.
<!--{/div}-->

<!--{div .tip tight}-->
**Filament Unger und andere Rollen ohne Strichcode:** Bei der Inventur ins Feld „Nummer eintippen“ die **C-Nummer** vom Etikett der Spule schreiben, z. B. `C33/023`. Die App merkt sie sich wie einen Strichcode; eine neue Nummer mit gleichem Anfang (`C33/031`) erkennt sie als dieselbe Sorte, solange alle gemerkten Nummern mit diesem Anfang zur selben Sorte gehören.

Du kannst die Nummer auch fotografieren: Die Funktion „Nummer vom Etikett lesen“ (Standard an) liest sie auf deinem eigenen Server per Texterkennung (Tesseract); nichts geht ins Internet. Sie erkennt Nummern im Format „C“, ein bis drei Ziffern, Schrägstrich, drei bis vier Ziffern. Ob Tesseract auf deinem Server installiert ist, prüfst du mit `tesseract --version`; ohne Tesseract bleibt das Eintippen. Bei einer neuen Nummer wählst du einmal die Sorte aus, danach erkennt die App sie.
<!--{/div}-->

<!--{div .tip tight}-->
**Strichcode wird nicht erkannt:** Die App liest Strichcodes auch auf schiefen Fotos (Funktion „Strichcodes auch schräg lesen“, Standard an). Ein Foto ohne Treffer braucht dafür ein, zwei Sekunden länger. Hilft das nicht: näher heran, gerade halten, gut beleuchten, oder die Nummer ins Feld „Nummer eintippen“ schreiben.

Dort geht auch ein Handscanner (USB oder Bluetooth): Er meldet sich als Tastatur, du brauchst keinen Treiber und keinen Klick in ein Feld. Ist die Funktion „USB-Scanner“ an (<i>Einstellungen › Funktionen</i>), kannst du damit auch ohne dieses Feld scannen. ⚠ Bluetooth-Scanner: Nicht an echtem Gerät geprüft. Die App erkennt einen Scan an mindestens 6 Zeichen im Abstand von höchstens 50 Millisekunden, gefolgt von Enter. Normales Tippen zählt nie. Der Code landet nicht im Textfeld, in dem der Cursor steht, und unten blendet die App ihn kurz ein. Unter *Ware einbuchen* zählt jeder Scan derselben Sorte die Anzahl um 1 hoch; einen neuen Code fragt die App einmal („Welche Sorte ist das?“). In der Inventur wird die Rolle abgehakt, sonst zeigt das Lager die Sorte. Ein Scanner mit QR-Leser, der einen Layerholm-Link liefert, öffnet Deckel, Fach oder Rolle; ein reiner 1D-Scanner liest keine QR-Deckel, dafür nimmst du die Handy-Kamera. Die Felder für die Nummer in Inventur und Unterwegs nehmen den Scan auch als Text an. UPC-A (12 Ziffern, vom Handscanner) und EAN-13 (13 Ziffern, von der Kamera) zählen als derselbe Code. Auf Android-Handys nutzt die App zuerst die Strichcode-Erkennung des Browsers, falls vorhanden; das ist noch nicht an einem echten Handy geprüft.
<!--{/div}-->

<!--{/div}-->

### Neue Rollen: Datenbank-Werte und Etikett-Foto

- **Werte aus der Filament-Datenbank:** Beim Anlegen über „Aus Filament-Datenbank übernehmen“ erscheint, wenn die Datenbank sie kennt, der Haken *Auch für den Steckbrief übernehmen* mit Temperaturen und Dichte. Die App füllt dabei nur leere Felder des Steckbriefs.
- **Etikett fotografieren, KI füllt aus** (Funktion „Etikett-Foto (KI)“, Standard aus): Neue Rolle › Foto vom Etikett, die KI liest Hersteller, Material, Farbe, Gewicht und Charge. Braucht *Einstellungen › KI*: Ollama (ein KI-Programm auf deinem eigenen Rechner) mit einem Bildmodell (Feld „Bildmodell“, z. B. `qwen2.5vl:3b` oder `gemma3:4b`) oder Claude/OpenAI per API-Schlüssel. Bei API-Anbietern geht das Foto an den Anbieter. Prüf das Ergebnis vor dem Speichern kurz.

### Sammelaktionen, Rückgängig und Restlänge

- **Auswählen** (unter *Werkzeuge ▾*): mehrere Rollen anhaken und auf einmal *umlagern*, als *getrocknet* oder *luftdicht* markieren, auf den *Einkaufszettel* setzen oder als *verbraucht* buchen. Mit der Funktion „Filamenttrockner über Steckdose“ gibt es dazu *In den Trockner*. Passen Platzzahl oder Material nicht zum neuen Lagerort, warnt das Fenster, ebenso beim Bearbeiten einer Rolle; umlagern kannst du trotzdem.
- **Rückgängig:** Nach „Verbraucht“, „Angebrochen“, „Getrocknet“ und Sammelaktionen steht ein paar Sekunden lang „Rückgängig“ unten im Bild. Verbrauchst du eine Rolle über das Restgewicht, die Waage, einen Druck, die Inventur, das AMS oder „Bearbeiten“, bekommst du den Knopf auch. Geht dabei ein Fenster auf, steht er im Fenster und wartet, bis du es schließt.
- **Restlänge in Metern:** neben Gramm ungefähr die Meter, gerechnet aus der Dichte (Steckbrief, sonst Standard je Material) und 1,75 mm Durchmesser.
- **Leerspulen-Gewicht lernen:** Beim „Verbraucht“ die leere Spule auf die Waage legen und das Gewicht eintragen, die App merkt es sich je Hersteller und Rollengröße.
- **Mehrere Standorte** (z. B. Keller und Werkstatt) bildest du mit Lagerorten und Unterorten ab: unter *Einstellungen › Lager › Lagerorte* bei Regalen und Boxen „liegt in“ wählen. Ein Unterort übernimmt den Haken „trocken“ vom Ort darüber. Setzt oder entfernst du ihn am Unterort selbst, gilt deine Angabe.
- **Lagerort-Regeln** (Funktion „Lagerort-Regeln und Platzvorschlag“): Im Fenster eines Lagerorts (✎) hakst du unter *Nur für* an, was dorthin gehört: *neue Rollen* (auch Refills), *angebrochene Rollen*, *neue Refills* und *Proben*, mehrere gleichzeitig. Ohne Haken nimmt der Ort alle Rollen. Mit **+ Eigene Art …** legst du eigene Arten an; umbenennen und löschen geht mit ✎. Eine Rolle bekommt ihre *Eigene Art* im Rollenfenster, über die Mehrfachauswahl oder beim Einbuchen. Einen Ort mit nur eigenen Arten schlägt die App nur für solche Rollen vor. Dazu wählst du auf Wunsch Materialien. Beim Einbuchen und beim Zurücklegen aus dem AMS schlägt die App danach einen passenden Platz vor. Ein Fach, bei dem nur *Proben* angehakt ist, nimmt nur Proben auf, Proben dürfen aber auch in andere Orte. Im Vorschlag hat das Probenfach Vorrang.
- **Schublade für Proben:** Liegt ein Unterort, bei dem nur *Proben* angehakt ist, in einem Regal, belegt er im Regal keinen Platz. Das Regal zeigt dann z. B. „21 von 21 belegt · Proben (Schublade) 3/20“. Anlegen: <span class="ui">Einstellungen › Lager › Lagerorte</span>, bei *Nur für* nur *Proben* anhaken, bei *liegt in* das Regal, bei *Max. Rollen* die Plätze der Schublade.
- **Neue Orte, Reihenfolge, Art:** Beim Anlegen übernimmt die *Vorlage* alles außer Name und QR-Etiketten. Die Orte stehen nach Name, bis du mit **Reihenfolge ändern** selbst sortierst; *Nach Name sortieren* stellt die alte Ordnung her. Unter *Art* wählst du *Filament-Lager*, *Zubehör und Ersatzteile* oder, mit der Funktion *Fertige Teile*, *Produktlager* oder *Filament und fertige Teile*.
- **AMS und CFS brauchen keinen Lagerort.** Die Fächer führt die App selbst, über *+ Lagerort anlegen* steht dazu ein Hinweis. Gibst du einem Ort einen Namen mit AMS, CFS, MMU, ACE oder einer deiner Einheiten, fragt die App vor dem Speichern nach. *Einstellungen › Lager › Lagerorte* zeigt auch die Fächer deiner Drucker mit den Rollen darin.
- **Restgewicht-Konflikt:** Hat sich das Gewicht einer Rolle inzwischen an anderer Stelle geändert, fragt die App, welcher Wert gilt.

### Lager-Werkzeuge

*Mehr › Lager-Werkzeuge* bündelt kleine Helfer (nicht zu verwechseln mit *Werkzeuge ▾* im Lager). Jeden kannst du einzeln abschalten. Als Reiter oben findest du:

- **Reste:** fast leere Rollen und was du früher mit so wenig Filament schon gedruckt hast.
- **Farbe suchen:** Wähle eine Farbe oder füge einen Farbcode ein. Die App zeigt die ähnlichsten Rollen im Lager.
- **Vergleichen:** zwei Sorten nebeneinander mit Preis je kg, Verbrauch, Fehldrucken und Druckwerten.
- **Aufräumen:** doppelte Farb-Schreibweisen zusammenführen, alte Steckbriefe und leere Lagerorte löschen.
- **Preise:** bezahlte Preise je kg einer Sorte über die Zeit, dazu die Preisprüfung.
- **Verliehen:** Auf der Rollenkarte *Verleihen* antippen, Namen und Rückgabedatum eintragen. Ist das Datum vorbei, erinnert die App einmal am Tag um 10 Uhr. In der Inventur steht die Rolle getrennt unter „Verliehen“ und zählt nicht als fehlend. Ist sie wieder da, tippst du auf *Zurückbekommen* auf der Rollenkarte, in der Inventur auf *Ist zurück*, oder du scannst sie. Verleihst du eine Rolle, die laut App in einem Fach steckt, fragt die App, ob du sie herausgenommen hast. Meldet der Drucker sie ohne Unterbrechung weiter im selben Fach, bleibt sie als verliehen eingetragen. Legst du eine verliehene Rolle ins Fach, fragt die App, ob sie zurück ist. Liest der Drucker ihren Chip, gilt sie als zurück.
- **Material:** Ratgeber zu PLA, PETG, ABS, ASA, TPU, PA, PC …: wofür, wie heiß, trocknen, draußen.

Außerdem im Lager und auf der Rollenkarte:

- **Charge / Lot:** auf der Rollenkarte die Chargennummer vom Etikett merken und Rollen derselben Charge finden.
- **Farbmischer** (Funktion „Farbmischer“, ab Werk an): Auf der Lager-Seite wählst du eine Wunschfarbe und eine Menge in Gramm. Die App schlägt bis zu drei Mischungen aus deinen Rollen im Lager vor (auch neue, keine Proben, nur mit Farbcode), mit Anteil und Gramm je Rolle. „nah dran“, „ungefähr“ und „weit weg“ sagen, wie gut die Farbe trifft. Das ist eine Näherung: Die App mischt die Farben wie Licht, echte Filamente mischen sich anders. Probiere die Mischung mit einem kleinen Stück aus. Die App bucht nichts und ändert kein Lager.
- **Foto je Rolle:** Auf der Rollenkarte hältst du ein Foto der Rolle fest, zum Beispiel für Rollen ohne lesbares Etikett. Die App verkleinert das Foto auf dem Gerät und speichert es in der Datenbank. Es wandert mit jeder Datensicherung und verschwindet, wenn du die Rolle löschst.
  - Orts- und Gerätedaten der Aufnahme entfernt der Server vor dem Speichern. Es gibt nur JPEG, höchstens 400 KB je Foto. Holst du eine gelöschte Rolle aus dem Papierkorb zurück, kommt sie mit ihrem Foto zurück. Löschst du sie dort endgültig, ist auch das Foto weg. Fotos gibt es nur mit der Funktion „Foto je Rolle“ unter *Einstellungen › Funktionen*. Wer nur ansehen darf, sieht das Foto, kann es aber nicht ändern.

### Luftfeuchte im Lager

*Mehr › Inventur &amp; Luftfeuchte › Luftfeuchte* (Funktion einschalten): je Lagerort ein Hygrometer aus Home Assistant zuordnen (z. B. `sensor.trockenbox_humidity`) und eine Grenze. Darüber kommt eine Meldung. Zeigt aktuelle Werte und die letzten 14 Tage. Adresse und Zugangsschlüssel von Home Assistant trägst du unter *Einstellungen › Strom &amp; Steckdosen › Zugänge* ein. Die PV-Anlage nutzt dieselbe Verbindung.

<!--{/section}-->

<!--{section .kap #k5}-->

<!--{div .keep}-->

## 5. Rolle, Steckbrief, Verbrauch

<!--{.lead}-->
Ein Tipp auf eine Rolle öffnet die Rollenkarte. Von dort aus erledigst du alles, was mit dieser Rolle passiert.

<!--{.small}-->
**So öffnest du sie:** In der Lagerliste auf die Rolle selbst tippen, auf Status, Preis oder Kaufdatum. Rechts daneben ändern die Knöpfe den Status oder das Restgewicht, **⋯** öffnet ebenfalls die Rollenkarte. Status-Knöpfe wie *Ist eingeschweißt*, *Ausgepackt* oder *Luftdicht verpackt* setzt du einzeln auf der Rollenkarte. Nach dem Scannen eines QR-Deckels oder NFC-Aufklebers öffnet sich die Rollenkarte von selbst.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-spool.jpg" alt="Bildschirmfoto (PC): Rollenkarte"><figcaption><span class="chip">PC</span>Rollenkarte</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-spool.jpg" alt="Bildschirmfoto (Handy): Rollenkarte"><figcaption><span class="chip m">Handy</span>Rollenkarte</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<table class="t">
    <tr><th style="width:34mm">Knopf</th><th>Wirkung</th></tr>
    <tr><td><b>Wiegen</b></td><td>Rolle mit Spule auf die Waage, Wert eintragen. Die App zieht das Leergewicht der Spule ab (je Hersteller einstellbar). Den Wert trägst du bei „Mit Spule gewogen“ ein. Kennt die App das Leergewicht nicht, wiege einmal eine leere Spule und trag den Wert ein; er gilt für alle Rollen dieses Herstellers in dieser Größe. Die Gewichte der Leerspulen stehen unter <i>Einstellungen › Lager › Leerspulen</i>, je Rollengröße eine eigene Zeile (Vorgabe z. B. Bambu 237 g, Filament Unger 235 g, Sunlu 221 g). Ohne eigenen Wert nimmt die App den Wert der Filament-Datenbank für genau diese Größe. Hat eine Rolle eine andere Spule, trägst du unter <i>Bearbeiten › Leerspule (g)</i> ihren Wert ein; leer heißt Wert des Herstellers. Die Rollenkarte zeigt, wann du die Rolle zuletzt gewogen hast (Waage oder von Hand).<br>Mit der selbst gebauten Waage (Kapitel 26) geht es auch ohne Tippen: Rolle im AMS antippen › <i>Mit Waage wiegen</i>.<br>Bucht die Waage eine neue Rolle, bei der mehr als 5 % und mehr als 20 g fehlen (Rollen bis 50 g: mehr als 5 g), gilt sie als angebrochen. Für Rollen ohne Chip und Deckel braucht die Waage Firmware 2.8 (Firmware: das Programm auf der Waage).</td></tr>
    <tr><td><b>Auf Leerspule?</b></td><td>Nur bei Proben bis 50 g: sagt der App, ob die Probe auf einer Leerspule liegt (Kapitel 4).</td></tr>
    <tr><td><b>Deckel zuordnen · Deckel abnehmen</b></td><td>Verbindet einen QR-Deckel mit dieser Rolle oder löst ihn wieder (Kapitel 18). Verpackte Rollen brauchen keinen Deckel, der Strichcode auf dem Karton reicht. Brichst du eine Rolle ohne Deckel an (auch durch Wiegen), fragt die App „Deckel aufstecken?“: freien Deckel in die Nabe stecken, <i>Deckel scannen</i> oder die Nummer eintippen, „Später“ geht auch. Im Fenster <i>Bearbeiten</i> zeigt die Zeile <i>QR-Deckel</i> den Deckel; dort scannst, ordnest oder nimmst du ihn ab.</td></tr>
    <tr><td><b>Kalibrierung · Trocknen · In den Trockner · Preise</b></td><td>Kalibrierwerte, Trocknungsprotokoll, Trockner-Steckdose und bezahlte Preise. Die Knöpfe siehst du, wenn die passende Funktion an ist.</td></tr>
    <tr><td><b>Anbrechen · Verbraucht · Zurückholen</b></td><td>Der Knopf wechselt mit dem Zustand. <i>Anbrechen</i> markiert eine neue Rolle als angebrochen. <i>Verbraucht</i> meldet sie leer: Sie verschwindet aus dem AMS und dem Bestand und steht weiter unter dem Filter <i>Verbraucht</i>. Von dort holt <i>Zurückholen</i> sie zurück.</td></tr>
    <tr><td><b>Verleihen · Zurückbekommen</b></td><td>Funktion „Verliehen“: Namen und Rückgabedatum eintragen (Kapitel 4).</td></tr>
    <tr><td><b>Zuletzt gedruckt</b></td><td>Die letzten 4 Drucke mit dieser Rolle, oben die Zahl aller Drucke und ihre Gramm. Der Abschnitt erscheint ab dem ersten Druck.</td></tr>
    <tr><td><b>Ist eingeschweißt · Ausgepackt</b></td><td>Nur bei <b>neuen</b> Rollen. „Ist eingeschweißt“ markiert eine Rolle, die noch in der Folie steckt (Schloss in der Lagerliste, keine Trocknen-Hinweise). „Ausgepackt“: Ab jetzt zählt die Zeit fürs Trocknen, auch wenn die Rolle noch nicht angebrochen ist.</td></tr>
    <tr><td><b>Luftdicht verpackt · Ausgepackt</b></td><td>Für angebrochene oder ausgepackte Rollen im <b>Vakuumbeutel</b> oder in einer <b>dichten Box</b> mit Trockenmittel: Die Zeit fürs Trocknen pausiert, bis du sie wieder herausnimmst (oder ins AMS legst).</td></tr>
    <tr><td><b>Leer</b> (Vorhersage)</td><td>Steht oben auf der Karte, wenn du in den letzten 60 Tagen mindestens 20 g davon verbraucht hast und sie nach diesem Tempo innerhalb eines Jahres leer würde. In der Lagerliste zeigt eine Sanduhr Rollen, die in den nächsten drei Wochen leer werden.</td></tr>
    <tr><td><b>Ins AMS legen</b> (liegt sie schon drin: <i>Anderes Fach</i>)</td><td>Drucker, AMS-Einheit und Fach antippen; ist das Fach belegt, fragt die App, wohin die alte Rolle kommt. Nach <i>Anbrechen</i> bietet die App das gleich an.</td></tr>
    <tr><td><b>Bearbeiten</b></td><td>Alle Daten der Rolle: Ort, Preis, Kaufdatum, Leerspule, Notiz.</td></tr>
    <tr><td><b>Etikett · NFC</b></td><td>Papier-Etikett 62 × 29 mm mit QR-Code; Link für einen NFC-Aufkleber (Kapitel 18).</td></tr>
    <tr><td><b>Steckbrief &amp; Profil</b></td><td>Daten, die für die ganze Sorte gelten (siehe unten).</td></tr>
    <tr><td><b>Verbrauch</b></td><td>Welche Drucke mit dieser Rolle gemacht wurden, mit Datum und Gramm. Aus dem Steckbrief heraus siehst du alle Rollen der Farbe und wählst oben die gewünschte Rolle aus.</td></tr>
  </table>

<!--{div .cols}-->

<!--{div}-->

### Steckbrief

Gilt für alle Rollen einer Sorte (z. B. „Bambu Lab PLA Basic Schwarz“): **Mindestbestand**, Düsen- und Betttemperatur, Druckplatte, Flow-Ratio, K-Wert, Lieferzeit in Tagen, Dichte, TD-Wert, eigene Zusatzfelder, das passende **Profil aus Bambu Studio** und Notizen.

**Eigene Filamentprofile aus dem Slicer:** Aus Bambu Studio, OrcaSlicer, PrusaSlicer, SuperSlicer oder Cura exportieren (Preset-Paket, Config-Bundle (Sammeldatei mit Profilen, .ini) oder .xml.fdm_material) und die Datei unter <span class="ui">Einstellungen › Lager › Filamentprofile aus dem Slicer</span> hochladen. Danach stehen die Profile im Steckbrief zur Auswahl („Eigenes Profil“) mit Temperaturen, Flussrate und Preis, und unter <span class="ui">Mehr › Sorten &amp; Farben › Filamentprofile</span> siehst du, was gegenüber einem **Vergleichsprofil** geändert ist.

Vorgegeben ist das Generic-Profil aus Bambu Studio; oben im Profil wählst du unter „Vergleichen mit“ stattdessen eines deiner eigenen Profile (Heft „Installation und Einrichtung“, Kapitel 13). Gleiches Material steht in der Auswahl oben, und dein Gerät merkt sich die Wahl je Sorte. So exportierst du: In Bambu Studio und OrcaSlicer *Datei › Exportieren › Preset-Paket exportieren*, in PrusaSlicer und SuperSlicer *Datei › Export › Config-Bundle exportieren*, in Cura *Einstellungen › Konfigurieren › Materialien*, Material wählen, *Exportieren*. Die Ansicht zeigt nur, was abweicht, gruppiert wie in Bambu Studio. Unter *Vergleich* stehen alle Profile eines Materials nebeneinander, mit der Spanne deiner Werte. Generic-Werte für OrcaSlicer, PrusaSlicer und Cura hat die App nicht. Mehrfachwerte stehen je Extruder-Variante (*Standard* und *High Flow*, also normale und schnelle Düse).

<!--{/div}-->

<!--{div}-->

### Verbrauch

Listet jeden Druck mit Druckname, Datum, Gramm und Kosten, dazu Wiege-Korrekturen. Oben wählst du *Alle Rollen* der Farbe oder **eine bestimmte Rolle**, benannt nach ihrem Platz (z. B. „AMS 2 Pro · Fach 2“, „Regal A“) oder Deckel, mit Rest und Kaufdatum. So siehst du z. B., wofür das grüne PETG draufgegangen ist.

<!--{/div}-->

<!--{/div}-->

### Kalibrierwerte

- **Kalibrierung** im **Steckbrief** der Sorte (Lager › Sorte aufklappen › Steckbrief &amp; Mindestbestand) oder in der Rollenkarte: K-Wert (Flow Dynamics / Pressure Advance), Flow-Ratio, Düsen- und Betttemperatur, max. Volumenfluss und eine Notiz, **je Düse** (0,2 bis 1,2 mm oder „alle / egal“, optional mit Art wie „gehärtet“), für **alle Rollen dieser Sorte** (gleicher Hersteller, Material und Farbe) oder **nur diese Rolle**. Beim Wechsel der Düse zeigt das Formular die schon gespeicherten Werte dieser Düse.
- Der Steckbrief listet die Werte je Düse. Was du für alle Rollen dieser Sorte mit „alle / egal“ als Düse speicherst, gilt als Grundwert.
- **K-Wert in der AMS-Ansicht:** unter jeder Rolle steht ihr K-Wert (Rolle, sonst Sorte, sonst Steckbrief; bei mehreren Düsen der für 0,4 mm oder einer ohne Düsenangabe, der zuletzt gespeicherte gewinnt). Bambu-Drucker melden im LAN-Modus (Betrieb nur im eigenen Netz) nur die *Nummer* des Flow-Dynamics-Profils, nicht den Wert selbst, und Abfragen beim Drucker lehnt die Firmware ohne Entwicklermodus (Schalter am Drucker, der Befehle von außen erlaubt) ab. Meldet ein Drucker doch einen K-Wert, zeigt die App diesen und der Kalibrier-Dialog bietet *Übernehmen* an.
- *Mehr › Sorten &amp; Farben › Kalibrierung* zeigt alle Einträge auf einen Blick.

### Trocknungsprotokoll

- Rollenkarte › **Trocknen**: alle bisherigen Trocknungen mit Dauer, Temperatur und Gerät (beim AMS die höchste Temperatur, die es innen gemessen hat); neue eintragen. Oben im Fenster zeigt eine kleine Zeichnung eine Trockenbox. Das Fenster *Mit Waage wiegen* hat eine Zeichnung mit Spule auf der Waage. Sie bewegt sich nur, wenn dein Gerät Bewegung erlaubt. Abschalten kannst du sie unter *Einstellungen › Funktionen › Komfort* mit „Kleine Bilder beim Wiegen und Trocknen“.
- Trocknet ein AMS mit Rollen darin, trägt die App es mit Dauer und Strom selbst ein. „Heute getrocknet“ zählt ebenfalls.
- **Trocknen-Hinweise:** Die App prüft täglich um 10 Uhr offene Rollen. Ohne Trocknen erinnert sie nach: TPU, TPE, PEBA, PVA, BVOH, PA, Nylon, PPA und PAHT nach 1 Woche, PC nach 2, PETG und PET nach 4, ASA und ABS nach 6, alles andere nach der Zahl unter *Hinweis nach … Wochen* (ab Werk 4). Liegt feuchteempfindliches Filament in einem AMS mit mindestens 40 % Luftfeuchte (Wert *feucht ab*), meldet sie das, außer es trocknet gerade. Per Telegram kommt für offene Rollen höchstens eine Meldung pro Woche und für ein feuchtes AMS höchstens eine pro Tag (Meldungsart *Trocknen empfohlen*). Die Werte stehen unter <span class="ui">Einstellungen › Preise für die Berechnung › Trocknen</span>.
- **Eingeschweißt und luftdicht:** Neue Rollen aus *Ware einbuchen* gelten als eingeschweißt, keine Trocknen-Hinweise, bis du auf der Rollenkarte „Ausgepackt“ tippst. Steckt eine angebrochene Rolle im **Vakuumbeutel** oder in einer **dichten Box mit Trockenmittel**, tippe „Luftdicht verpackt“: Die Zeit fürs Trocknen pausiert, bis du „Ausgepackt“ tippst oder die Rolle ins AMS legst. Die Tage im Beutel zählen auch danach nicht mit. Lege ganze Trockenschränke oder große Boxen als Lagerort mit Haken „trocken“ an. Dann gilt das für alles darin.

### HueForge

- Im **Steckbrief** jeder Sorte steht der **TD-Wert** (Lichtdurchlässigkeit für Farbbilder). Leer = Wert aus der Farbtabelle des Herstellers (Filament Unger hat sie für alle Farben).
- *Einstellungen › Datensicherung &amp; Export*: **Für HueForge exportieren** erzeugt eine HueForge-Bibliothek (JSON) mit allen Sorten im Bestand, die Farbcode und TD-Wert haben. **TD-Werte aus HueForge** liest eine HueForge-Bibliothek und übernimmt die TD-Werte passender Sorten (Hersteller, Material und Farbe).

<!--{/section}-->

<!--{section .kap #k6}-->

<!--{div .keep}-->

## 6. Kleinteile, Düsen, Druckplatten, Zubehör, fertige Teile

<!--{.lead}-->
Neben den Rollen führt das Lager alles andere, was in der Werkstatt liegt, je als Reiter oben unter *Lager*. Jeder Bereich lässt sich unter *Einstellungen › Funktionen* abschalten.

<!--{div .pair .short style="--qh:75mm"}-->

<figure class="desk"><img src="../booklets/images/desk-small-parts.jpg" alt="Bildschirmfoto (PC): Kleinteile mit Bestand und Mindestmenge"><figcaption><span class="chip">PC</span>Kleinteile mit Bestand und Mindestmenge</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-small-parts.jpg" alt="Bildschirmfoto (Handy): Kleinteile"><figcaption><span class="chip m">Handy</span>Kleinteile</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Kleinteile

- *Lager › Kleinteile*: Einschmelzmuttern, Magnete, Schrauben, Kugellager … mit Bestand, Mindestmenge, Lagerort und Nachkauf-Link. ＋/− bucht (mit Umschalt-Taste: Menge eingeben). Fällt der Bestand durch eine Buchung unter die Mindestmenge, kommt eine Meldung. Bei Teilen unter der Mindestmenge setzt der Knopf mit dem Einkaufswagen das Teil auf den Einkaufszettel.
- **Benötigtes Material je Modell** (Modell in der Bibliothek öffnen › *Benötigtes Material* › *✎ Material bearbeiten*): welche Teile ein Druck braucht, mit ✓/✗ gegen den Bestand; neue Teile lassen sich dort direkt anlegen. Gilt auch, wenn das Modell in die Warteschlange kommt. „Verbrauch abbuchen …“ zieht sie für *n* Stück ab.
- **Sortiment aufteilen:** Ein Set (z. B. „M3-Schraubenset, 1051 Stück“) antippen › *Set aufteilen …*, je Größe eine Zeile mit Anzahl. Daraus werden eigene Kleinteile mit Bestand und Stückpreis (Set-Preis ÷ Stückzahl); bleibt nichts übrig, verschwindet das Set, Kauf und Stücklisten wandern zum ersten neuen Teil. So rechnet die Stückliste genau, und du siehst, was noch da ist.
- **Doppelte zusammenführen:** Zweimal dasselbe gekauft und zwei Einträge? Einen antippen › *⇄ Zusammenführen …*: Die App addiert den Bestand, mittelt den Stückpreis nach Menge und hängt die Verweise um. Zählen beide Einträge in verschiedenen Einheiten, fragt die App vorher. Das Zusammenführen kannst du nicht rückgängig machen. Die Liste weist oben auf Doppelte und Sortimente hin.
- **Kosten je Druck:** Braucht ein Druck Kleinteile, kosten sie mit (Preis je Einheit × Menge), in *Druck erfassen* und unter *Schnell rechnen* bei „Kleinteile“. Kommt der Druck aus der Warteschlange, übernimmt die App das dort eingetragene Material (gleicher Name) automatisch; die Druckkosten zeigen eine eigene Zeile „Kleinteile“.
- **Aus den Ausgaben:** Ausgaben mit der Kategorie „Kleinteile“ stehen unten unter *Gekauft*. *Ins Lager …* legt daraus ein neues Kleinteil an oder bucht die Menge bei einem vorhandenen zu (bei einem neuen Teil rechnet die App den Stückpreis aus dem Betrag).

### Leerspulen

- *Lager › Leerspulen*: je Sorte (z. B. „Bambu Lab Mehrweg-Spule“) die Anzahl mit + und − führen.
- Sorten mit „Beim Aufbrauchen automatisch +1“ zählen selbst eine dazu, wenn eine passende Rolle (gleicher Hersteller und Größe) leer wird.
- **Refills** (Häkchen „Refill“ an der Rolle): Brichst du einen an, ist eine Mehrweg-Spule belegt (−1). Ist er aufgebraucht, ist sie wieder frei (+1).
- **Nach „Verbraucht“ fragen:** Tippst du bei einer einzelnen Rolle (Liste oder Rollenkarte) auf „Verbraucht“, fragt der Dialog „Rolle verbraucht“: **Leere Spule zu den Leerspulen buchen?** Die passende Sorte (gleicher Hersteller und Größe) ist vorausgewählt, sonst „neu: &lt;Hersteller&gt; · Leerspule“ mit dem Gewicht. *Ja, buchen* zählt eine dazu, *Nein, weggeworfen* nicht. Dieselbe Rolle lässt sich nicht doppelt buchen. Bei Refills (ohne eigene Spule) kommt die Frage nicht. Bei Sammelaktionen zählt die passende Sorte automatisch, und zwar nur Sorten mit „Beim Aufbrauchen automatisch +1“.
- **Verkauft / Entsorgt:** Anzahl je Sorte eintragen; bei *Verkauft* zusätzlich den Erlös gesamt (€) und auf Wunsch eine Notiz (z. B. Kleinanzeigen). Der Erlös wird nach Stückzahl auf die Sorten verteilt und im Verlauf gezeigt. Oben steht „Bisher … verkauft für … € · … entsorgt“. Mehr als vorhanden geht nicht.
- Liegen mehr **Refills** im Lager oder auf dem Einkaufszettel als freie Mehrweg-Spulen da, erscheint ein Hinweis.

### Düsen & Hotends

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-hotends.jpg" alt="Bildschirmfoto (PC): Hotends nach Düsengröße, mit der Zahl der verbauten"><figcaption><span class="chip">PC</span>Hotends nach Düsengröße, mit der Zahl der verbauten</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-hotends.jpg" alt="Bildschirmfoto (Handy): Hotends"><figcaption><span class="chip m">Handy</span>Hotends</figcaption></figure>

<!--{/div}-->

- *Lager › Düsen & Hotends*: jede Düse mit Durchmesser, Art (z. B. gehärtet, High Flow), Zustand (Im Lager, Verbaut, Defekt, Ausgemustert), Kauf und Kosten. Ein verbautes Hotend gehört zu einem Drucker und einem **Platz** (bei zwei Düsen links oder rechts, beim Düsenwechsler des H2C auch das Fach).
- Beim Buchen eines Drucks schlägt die App das Hotend vor, das am Platz der Datei sitzt. Ist dort keines eingetragen, weist sie darauf hin, statt eines vom anderen Platz zu nehmen. Die Warteschlange vergleicht den Düsendurchmesser der Datei mit der verbauten Düse.
- **Düse wechseln:** Unter der Druckerkarte steht die verbaute Düse mit dem Knopf **Wechseln**, auch an der verbauten Düse in der Liste. Wähle die neue aus dem Lager und sag, wohin die alte kommt. Eine eingelagerte Düse behält ihren Drucker. Ab zwei Druckern kannst du die Liste nach Drucker sortieren. Direkt danach nimmt **Rückgängig** den Wechsel zurück. Die App trägt den Wechsel nur ein; am Drucker baust du die Düse selbst um. Dein Eintrag bleibt, auch wenn der Drucker noch die alte Seriennummer meldet. Die Drucker-Seite zeigt dann deine Düse und darunter, welche der Drucker noch meldet. Hat eine Düse keinen Chip, meldet der Drucker keine Seriennummer. Dann steht dort der Name der Düse, die du an diesem Platz eingetragen hast. Am Düsenwechsler klappt das nur, solange genau ein Fach leer ist. Trägst du eine zweite Düse auf einen belegten Platz ein, fragt die App, wohin die erste kommt.
- **Seriennummer:** Trägst du sie ein und meldet ein Bambu-Drucker (H2C) ein Hotend mit dieser Nummer, setzt die App Drucker, Platz, Wechsler und Fach selbst und zeigt die **Laufzeit laut Drucker**. Mehr dazu in Kapitel 7.
- Die Zähler-Kacheln (im Lager, verbaut, defekt/alt) filtern die Liste; ein zweiter Tipp hebt den Filter auf. Je Drucker zeigt <span class="ui">Einstellungen › Drucker &amp; Mehrfarb-Einheiten</span> im Abschnitt **Verbaute Hotends** Platz, Größe, Flow und Seriennummer und lässt sie bearbeiten.

### Druckplatten

*Lager › Druckplatten*: jede Platte mit Typ, Größe und Drucker. Beim Anlegen helfen Vorlagen (Bambu Lab Textured PEI, Smooth PEI, Cool Plate SuperTack, Dual-Texture PEI, BIQU CryoGrip Pro, Princore Prinplate …), Name, Typ, Shop und Farbe werden ausgefüllt. Bei mehreren Druckern gehört jede Platte zu einem Drucker; erfasst du einen Druck vom Drucker, stehen nur dessen Platten zur Wahl, vorausgewählt ist die Platte, die „im Drucker liegt“. Hat der Drucker keine eigene, stehen die Platten ohne Drucker zur Wahl.

### Zubehör

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-accessories.jpg" alt="Bildschirmfoto (PC): Zubehör mit Bestand je Lagerort"><figcaption><span class="chip">PC</span>Zubehör mit Bestand je Lagerort</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-accessories.jpg" alt="Bildschirmfoto (Handy): Zubehör"><figcaption><span class="chip m">Handy</span>Zubehör</figcaption></figure>

<!--{/div}-->

- *Lager › Zubehör*: Zubehör, Ersatzteile, Werkzeug und Verbrauchsmaterial aus deinen **Ausgaben**, mit Bestand. Beim Kauf trägst du ein, wie viele Stück in der Packung sind; die App rechnet den Stückpreis.
- **Entnehmen und umbuchen:** ein Stück „im Lager“, „an Drucker X“ (in Benutzung) oder „aufgebraucht“. So siehst du, welches Teil wo steckt.
- **Umbenennen:** War ein Artikel falsch beschrieben, öffnest du den Posten und tippst auf *✎ Bezeichnung …*. Der Name ist die Bezeichnung des Kostenpostens, die neue steht deshalb auch unter Ausgaben und in der Auswertung. Es bleibt ein Posten, nichts zählt doppelt.
- **Lagerort für Zubehör:** Beim Anlegen eines Lagerorts (*Einstellungen › Lager › Lagerorte*) wählst du bei *Art* „Zubehör und Ersatzteile“, z. B. für die Schublade der Panda-Station. Dort liegt kein Filament, der Ort fehlt in jeder Rollen-Auswahl. Düsen und Kleinteile lassen sich ihm zuordnen; die Liste der Lagerorte zeigt, wie viele Teile dort liegen. Er belegt keinen Platz im übergeordneten Ort. Liegen in einem Ort noch Rollen, kannst du ihn nicht auf diese Art umstellen. Bestehende Lagerorte bleiben Filament-Lager.
- Die Ausgaben zählen weiter genau einmal: unter *Ausgaben* und, wenn zugeordnet, bei den Kosten je Drucker.

### Fertige Teile

Für alles, was du auf Vorrat druckst, etwa für Freunde, den Markt oder deinen Shop. Die Funktion ist ab Werk aus: *Einstellungen › Funktionen › Fertige Teile*. Danach liegt die Seite unter *Lager › Fertige Teile*.

- **Produkt anlegen:** Name, Farben oder Ausführungen und je Ausführung ein Mindestbestand. Besteht ein Produkt aus mehreren Teilen (Dose und Deckel), trägst du die Teile und die Stückzahl je Produkt ein.
- **Drucke zuordnen:** Beim Erfassen, Bewerten oder Ändern eines Drucks wählst du unter **Für den Vorrat** Produkt, Farbe, Teil und Stückzahl. Gute Drucke zählen ganz, teilweise gelungene anteilig, Fehldrucke gar nicht.
- **Buchen:** Anfangsbestand, Reservierung, Verkauf, Eigenbedarf, Geschenk, Ausschuss und Korrektur. Verkaufst du nicht, heißt die Buchung „Verkauf“ dort „Weggegeben“, und „Geschenk“ fällt weg. Unter *Verlauf* änderst oder löschst du Buchungen. Die Seite zeigt je Farbe, was gedruckt, lagernd, reserviert und frei ist, und erinnert unter dem Mindestbestand.
- **Kosten je Stück und Wert im Lager:** Die App bildet den Durchschnitt aus den Druckkosten. Fehlt eine Angabe, steht dort „unbekannt“. Der Wert ist keine Bewertung für die Steuer. Stücke, die du für ein Projekt nimmst, zählen dort unter **Aus dem Bestand**. Zuerst nimmt ein Projekt die Stücke, die du für dieses Projekt gedruckt hast. Ihre Kosten stehen schon bei seinen Drucken und zählen nicht noch einmal. Danach kommen freie Stücke, zuletzt die anderer Projekte, jeweils zum Durchschnitt.
- **Lagerorte:** Mit der *Art* Produktlager oder *Filament und fertige Teile* (Kapitel 4) legst du fest, wo Stücke liegen. Du kannst sie umlagern und in der Liste der Lagerorte zählen.
- **Rechnung:** Nach *Rechnung stellen* fragt die App, ob die Stücke aus dem Bestand gehen, und nach einem Storno, ob sie zurückkommen. Was reserviert war, ist dann wieder reserviert. Löschst du ein Projekt, werden seine reservierten Stücke frei. Holst du es aus dem Papierkorb zurück, sind sie wieder reserviert. Die Frage schaltest du unter *Funktionen* mit „Bei Rechnung nach dem Bestand fragen“ aus.

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-products.jpg" alt="Bildschirmfoto (PC): Fertige Teile mit Kosten"><figcaption><span class="chip">PC</span>Fertige Teile mit Kosten</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-products.jpg" alt="Bildschirmfoto (Handy): Fertige Teile mit Kosten"><figcaption><span class="chip m">Handy</span>Fertige Teile mit Kosten</figcaption></figure>

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k7}-->

<!--{div .keep}-->

## 7. Drucker live, auch mehrere

<!--{.lead}-->
Du verbindest jeden Drucker im Heimnetz: **Bambu Lab** direkt (IP, Seriennummer, LAN-Zugangscode), andere Hersteller über **Klipper (Moonraker)** (Drucker-Software, Moonraker ist ihre Schnittstelle), **OctoPrint**, **PrusaLink** oder, in der Testphase, **Creality K1/K2** ohne Root (ohne Eingriff ins System des Druckers). **Raise3D Pro2** liest die App nur. Der **Creality K2** (auch Plus und Pro) mit CFS (dem Spulenkasten von Creality) läuft über Klipper (Moonraker). Wie das geht, steht im Heft „Installation und Einrichtung“, Kapitel 7. Oben auf der Seite schaltest du zwischen den Druckern um; jeder Knopf zeigt, was der Drucker gerade tut.

<!--{div .tip .warn tight}-->
**Was geprüft ist:** An einem echten Drucker ist nur der Bambu Lab H2C erprobt, der K2 teilweise. Alle anderen Bambu-Modelle sowie Klipper, OctoPrint und PrusaLink sind nicht an echten Geräten geprüft.
<!--{/div}-->

<!--{div .pair}-->

<figure class="desk tall"><img src="../booklets/images/desk-printer-h2c.jpg" alt="Bildschirmfoto (PC): H2C Werkbank druckt: beide Düsen mit Hotend, darunter der Düsenwechsler" style="object-view-box: inset(34% 3% 3% 37%)"><figcaption><span class="chip">PC</span>H2C Werkbank druckt: beide Düsen mit Hotend, darunter der Düsenwechsler</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-printer-p1s.jpg" alt="Bildschirmfoto (Handy): umgeschaltet auf P1S Keller"><figcaption><span class="chip m">Handy</span>umgeschaltet auf P1S Keller</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

- **Grafik des eigenen Modells:** Bambu Lab (A1 mini, A1, A2L, P1P, P1S, P2S, P3C, X1C, X1E, X2D, H2S, H2D, H2C, H3C) und eigene Bauformen für andere Drucker (Abschnitt „Andere Hersteller“, Übersicht im Anhang). Auf dem Bett wächst während des Drucks ein Emoji oder eine eigene Grafik Schicht für Schicht (Abschnitt „Was beim Drucken entsteht“).
- Druck, Fortschritt, Schicht, Restzeit und Uhrzeit „fertig um“, Temperaturen von Düse(n), Bett und Kammer, Druckplatte.
- **Verlauf des Drucks** mit Uhrzeit: gestartet, pausiert (mit Grund im Klartext), Druckerfehler, fortgesetzt, fertig, „Teil kann runter“. Bei einer Pause stehen Fortschritt und Schicht dabei. Die App schreibt den Verlauf auch auf, wenn Telegram und ntfy aus sind. Du siehst ihn auf der Drucker-Seite unter *Dieser Druck*, bei neuen Drucken unter *Verlauf* und beim gebuchten Druck im *Verlauf*; mit Meldungen ist er dort aufgeklappt.
- Optional die aktuelle Leistung in Watt, wenn der Drucker an einer Mess-Steckdose hängt (Kapitel 19).
- **Druckerfehler im Klartext** mit Link zur Hilfe im Bambu-Wiki. Kennt Bambu einen Code nicht, kannst du mit *✎ Text vom Display eintragen* selbst einen Text hinterlegen (Admin und Werkstatt); er erscheint dann auch in den Benachrichtigungen. Die Texte holt die App von Bambu (deutsch, sonst englisch), sobald du einen Bambu-Drucker eingetragen hast, und dann einmal pro Woche. Codes ohne Text zeigt sie an, meldet sie aber nicht.
- Mit der Funktion „Druckermeldungen ausblenden“ steht neben jeder Druckermeldung ein ✕. Die Meldung verschwindet auf diesem Gerät, solange sie ansteht.
- **Defekt melden** unter der Ansicht legt eine Reparatur an (Kapitel 17).
- **Drucker suchen:** *Im Netz suchen* (*Einstellungen › Drucker &amp; AMS*) findet Bambu-Drucker durch Zuhören. Mit der Funktion „Druckersuche auch für Klipper, OctoPrint, Prusa &amp; Creality“ (ab Werk an) fragt sie zusätzlich einmal die Adressen deines Heimnetzes an (bis zu 254 je Netz, höchstens zwei private Netze) und liest bei offenen Ports eine einzige Seite. Sie startet nur auf Knopfdruck. In Docker trägst du dein Heimnetz unter „Anderes Heimnetz durchsuchen“ ein. Manche Router, Firewalls oder Sicherheitsprogramme melden das als „Portscan“ (jemand prüft, welche Türnummern offen sind). Das ist dann diese Suche, harmlos. Wer sie nicht möchte, schaltet die Funktion unter *Einstellungen › Funktionen* aus; die Bambu-Suche bleibt.
- **Verbunden, aber keine Daten:** Nimmt ein Bambu-Drucker die Verbindung an und sendet drei Minuten lang nichts, steht bei ihm „verbunden, aber keine Daten. Prüf die Seriennummer“. Vergleiche die Seriennummer in den Einstellungen mit der am Drucker. So lange lehnt die App Befehle ab und nennt den Grund. Sobald Daten kommen, verschwindet der Hinweis.
- **Drucker lehnt ab:** Lehnt ein Bambu-Drucker den Start, die Pause, das Abbrechen oder eine Fach-Einstellung ab, sagt die App dir das. Fehlt der Entwicklermodus, nennt sie auf Deutsch, was du einschalten musst. Andere Gründe zeigt sie so, wie der Drucker sie meldet, oft auf Englisch.
- **Hinweise im Druck:** In der Warteschlange legst du je Eintrag bis zu 8 Hinweise fest, zum Beispiel „bei 40 %: Magnete einlegen“. Sobald der Druck so weit ist, meldet die App den Hinweis einmal über Telegram, ntfy, E-Mail oder Push, je nachdem, was du unter *Einstellungen › Benachrichtigungen & E-Mail* eingerichtet hast. Die Meldung gehört zur Art „Druck“. Die App steuert den Drucker dabei nicht. War die App aus und holt sie den Stand erst spät nach, lässt sie einen Hinweis weg, der mehr als 10 Prozentpunkte zurückliegt. Bei mehreren Stück eines Eintrags meldet sie die Hinweise bei jedem Druck neu. Unter *Einstellungen › Funktionen* („Hinweise im Druck bei Fortschritt“) schaltest du das ab.
- **Fortschritt im Tab-Titel:** Läuft ein Druck, steht vor dem Titel des Browser-Tabs zum Beispiel „▶ 42 %“, bei Pause „⏸“. Läuft mehr als ein Druck, zeigt der Titel den mit dem größten Fortschritt und „(+1)“ für jeden weiteren. Du siehst den Stand auch, wenn der Tab im Hintergrund liegt. Unter *Einstellungen › Funktionen* („Fortschritt im Tab-Titel“) schaltest du das ab.
- **Statuslicht (WLED)** (Funktion „Statuslicht“ unter *Einstellungen › Funktionen*, ab Werk aus): Die App steuert eine WLED-Lampe (LED-Streifen mit eigener Steuerung) in deinem Heimnetz. Rot heißt Fehler oder Pause, blau heißt Druck, grün heißt fertig, aus heißt nichts zu zeigen. Du trägst die Adresse unter *Einstellungen › Drucker &amp; AMS* ein, zum Beispiel `192.168.1.50`, und prüfst sie mit „Lampe testen“. Nur ein Admin ändert die Adresse. Die App nimmt nur Adressen im Heimnetz an und nur die Ports 80 und 8080. Jeder Farbwechsel und jeder Fehler steht im Protokoll. Ohne Adresse sendet die App nichts. Ungeprüft an echter WLED-Hardware.
- **Drucker sperren** unter der Ansicht: Du schreibst einen Grund auf, zum Beispiel „Düse verstopft“. Die Warteschlange schlägt den Drucker dann nicht mehr vor und schickt ihm keine Datei. Grund und dein Name stehen in der Warteschlange, unter der Druckeransicht und im Werkstatt-Tablet. Der Drucker-Umschalter und die *Startübersicht* zeigen nur den Grund. Mit **Sperre aufheben** gibt jeder mit Schreibrecht den Drucker wieder frei. „Nur ansehen“ darf nicht sperren. Der Drucker selbst bekommt davon nichts mit. Unter *Einstellungen › Funktionen* („Drucker sperren“) schaltest du das ab.

### Rund um den Drucker

- **Zettel schreiben:** Auf der Druckerseite und auf dem Werkstatt-Tablet tippst du unter dem Drucker auf den Knopf, zum Beispiel „linke Düse tauschen“. Der Zettel steht mit Datum und Namen dort, auf der Kachel und im Fenster vor dem Start, bis du ihn mit *✓ Erledigt* abhakst. Gäste sehen ihn nicht.
- **Aufkleber für den Drucker:** Ein QR-Aufkleber oder NFC-Chip öffnet die Seite dieses Druckers. Im Code steht nur die Nummer des Druckers. ⚠ NFC für den Drucker ist nicht an einem echten Gerät geprüft.
- **Eingelegte Rollen auf der Druckerseite:** Unter dem Drucker siehst du alle AMS und die externe Spule im Kleinen. Tippe ein Fach an, um die Rolle zu öffnen. Ausschalten: *Funktionen › Eingelegte Rollen auf der Druckerseite*.
- **Wartung am Drucker:** Druckerseite, Werkstatt-Tablet, Startübersicht und das Fenster *An … senden* nennen fällige Aufgaben. Sie sperren nichts. Ausschalten: *Funktionen › Fällige Wartung am Drucker zeigen*.
- **Bambu nach neuer IP wiederfinden** (ab Werk aus): Ist ein Drucker ein paar Minuten nicht erreichbar, sucht die App im Heimnetz nach seiner Seriennummer. Sie stellt die Adresse von allein nur um, wenn der Drucker dasselbe Zertifikat zeigt. ⚠ Nicht an einem echten Gerät geprüft.
- **Sensoren aus Home Assistant** (ab Werk aus): Je Drucker wählst du unter *Einstellungen › Drucker & Mehrfarb-Einheiten* bis zu vier Sensoren, etwa die Raumtemperatur. Die App liest nur. ⚠ Nicht mit einem echten Home Assistant geprüft.

<!--{div .tip tight}-->
**Mit zwei Druckern:** Jeder Drucker hat seine eigene Verbindung, eigene Drucke, eigene Meldungen (mit Druckernamen, z. B. „⏸ Pause – P1S Keller“), eigene Wartung und eigene Kosten pro Stunde. Die AMS-Einheiten werden dem jeweiligen Drucker zugeordnet; Drucker ohne AMS (z. B. Prusa, Voron, Ender) bekommen ein Fach **„Spule am Drucker“**. Dort legst du die Rolle ein, die gerade dranhängt.
<!--{/div}-->

### Andere Hersteller: eigene Zeichnungen

Für Drucker, die über Klipper, OctoPrint, PrusaLink oder Creality angebunden sind, wählst du unter <span class="ui">Einstellungen › Drucker &amp; Mehrfarb-Einheiten › Modell</span> (nur mit Bambu heißt der Abschnitt <i>Drucker &amp; AMS</i>) die passende Bauform (Prusa MK4, MINI, XL, CORE One, Voron, Creality K1/K2, Ender/Neptune/Kobra, CoreXY offen …). Die Zeichnung zeigt dann Fortschritt, fahrenden Kopf oder fahrendes Bett, das entstehende Motiv und die Spule am Drucker in der Filamentfarbe. Es sind vereinfachte eigene Zeichnungen, keine Herstellerbilder. Eine Übersicht steht im Anhang.

### H2C: Hotends und Düsenwechsler

Funktion „Hotends am Drucker erkennen (Bambu H2C)“, Vorgabe an. Die Live-Ansicht zeigt je Düse das eingesetzte Hotend, z. B. „0,4 mm · gehärtet · High Flow“, mit seiner **Laufzeit laut Drucker**, darunter die sechs Fächer des Düsenwechslers (belegt mit Durchmesser, leer oder „am Kopf“). Beim P3C und H3C stehen dort die 7 oder 9 Druckköpfe. An einem echten P3C oder H3C ist das noch nicht erprobt.

- **Hotend zuordnen:** Kennt die App ein gemeldetes Hotend noch nicht, bietet sie *Hotend zuordnen* an: Du wählst ein vorhandenes oder legst es als neues an. Das passiert nur auf deinen Klick. Hat ein Hotend im Lager die passende **Seriennummer**, setzt die App Drucker, Platz und Fach selbst und bucht es als „verbaut“.
- **„Hotend … ist nicht mehr im Drucker. Wohin damit?“** Meldet der Drucker an einem Platz ein anderes Hotend als eingetragen, fragt die App in der Live-Ansicht und in der Hotend-Liste: *Ins Lager*, *Defekt*, *Entsorgt* oder *Später*. Geändert wird nur auf deine Antwort; bei „Defekt“ bietet sie an, eine Reparatur zu melden. Wechselt ein Hotend nur zwischen Fach und Kopf oder ist der Drucker aus, kommt keine Frage.
- **„Der Drucker meldet noch Hotend … Steckt es drin?“** Du hast das Hotend hier anders eingetragen, der Drucker meldet es aber nach zehn Minuten oder nach einem neuen Druck noch. Bei *Ja, es steckt drin* trägt die App es wieder als verbaut ein, und das Hotend, das sie dort führt, kommt ins Lager. Bei *Nein, mein Eintrag stimmt* bleibt dein Eintrag. An einem echten H2C ist dieser Weg noch nicht erprobt.

### Zusatzkamera

Funktion „Zusatzkamera je Drucker“ (Standard aus). Hat dein Drucker keine Kamera oder willst du einen anderen Blickwinkel, trägst du unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> beim Drucker die Einzelbild-Adresse einer eigenen Kamera ein (z. B. Raspberry Pi oder IP-Kamera, nur http/https). Sie ersetzt dann das Kamerabild dieses Druckers, beim Kamera-Test, in Telegram, beim Foto am Druckende und im Zeitraffer. Adressen mit Name und Passwort vor dem Rechnernamen (`name:passwort@`) gehen noch nicht.

### Diagnose-Aufzeichnung

Für neue Modelle oder seltsames Verhalten: In der Druckerkarte unter *Einstellungen › Drucker &amp; AMS* zeichnet **Diagnose aufzeichnen** (nur Admins) 1 Minute (Vorgabe), 2 oder 5 Minuten lang auf, was der Drucker meldet, für alle Anbindungen (Bambu, Klipper, OctoPrint, PrusaLink, Creality). Die App liest nur. Bei Bambu steht in der Datei auch, wie viele Dateien und welche üblichen Ordner die letzte Suche nach einer Druckdatei auf der Karte fand, ohne Dateinamen. Seriennummern, Zugangscodes und Passwörter, IP- und MAC-Adressen, WLAN-, Geräte- und Benutzernamen, E-Mail-Adressen und Dateinamen ersetzt sie durch Platzhalter. Du siehst die Datei, bevor du sie weitergibst. Die App sendet nichts automatisch. **Neu aufzeichnen** fragt nach, solange du die fertige Aufzeichnung nicht heruntergeladen hast.

<!--{div .tip .warn tight}-->
**Von sich aus steuert die App nichts:** Sie liest mit. Starten, pausieren, abbrechen geht weiter wie gewohnt: Bambu Studio, Bambu Handy, PrusaSlicer, Mainsail/Fluidd, OctoPrint, PrusaLink, Prusa Connect oder das Display. Ausnahmen gibt es nur, wenn du sie einschaltest, auf eigene Gefahr: *Live-Steuerung*, *Datei an Bambu senden und starten*, *Datei direkt an Klipper, OctoPrint, PrusaLink senden*, *AMS-Fach vom Handy einstellen* und das Schalten von Steckdosen. **Nur bei Bambu Lab:** Meldet ein Drucker „lehnt ab“, obwohl der Code stimmt, muss am Drucker der LAN-Modus mit Entwicklermodus aktiv sein (Heft „Installation und Einrichtung“, Kapitel 7). Dann gehen Bambu-Cloud und Bambu Handy nicht mehr, also überleg dir das gut.
<!--{/div}-->

### Live-Steuerung

<!--{div .tip tight}-->
**⚠ Auf eigene Gefahr:** Die Befehle gehen direkt an den Drucker. Nur nutzen, wenn du ihn siehst oder sicher weißt, dass das Druckbett frei ist. Die Nutzung erfolgt auf eigene Gefahr; die Software wird ohne Gewähr bereitgestellt. Einzelheiten zur Haftung stehen in der Lizenz und im Haftungshinweis.
<!--{/div}-->

Unter *Einstellungen › Funktionen › Live-Steuerung* einschalten (Standard: aus). Dann stehen auf der Drucker-Seite unter der Grafik **Pause**, **Fortsetzen**, **Abbrechen** und **Düse / Bett** heizen (PrusaLink: ohne Heizen). Jeder Befehl fragt vorher nach; die App schickt nie von sich aus Befehle. Pause ist an keinem echten Drucker erprobt. Pause, Fortsetzen und Abbrechen sind grau, wenn sie zum Stand des Druckers nicht passen; kennt die App den Stand nicht, bleiben sie bedienbar. Nur mit Rolle Werkstatt oder Admin. Bei Bambu Lab muss der Drucker im LAN-Modus Befehle annehmen (je nach Firmware „Entwicklermodus“).

### Creality K1/K2 ohne Root (Testphase)

<!--{div .tip .warn tight}-->
**Noch nicht an einem echten Gerät geprüft (Testphase).** Das gilt für diese Schnittstelle. Wenn du einen K1 oder K2 hast: Rückmeldung über *Hilfe › Fehler melden* hilft.
<!--{/div}-->

- Funktion „Creality K1/K2 ohne Root“ einschalten (Standard aus), dann unter *Einstellungen › Drucker &amp; Mehrfarb-Einheiten* den Typ **„Creality K1 / K2 ohne Root“** wählen. Nötig ist nur die IP-Adresse.
- Die App liest den Stand, den die Original-Firmware im Heimnetz auf Port 9999 sendet (so wie Creality Print). Die App liest nur. Die Druckdatei kann die App auf diesem Weg nicht holen. Kamera nur bei der K1-Serie (MJPEG, ein Video aus Einzelbildern, Port 8080).
- Ist der Drucker gerootet und läuft Klipper, lieber den Typ **Klipper (Moonraker)** nehmen.
- **Snapmaker U1:** Wähle den Typ **Klipper (Moonraker)** und das Modell **Snapmaker U1**. Die App liest den Stand wie bei jedem Moonraker-Drucker. Mit „Mehrere Fächer bei Klipper & Creality“ soll sie die vier Werkzeugköpfe als Fächer zeigen. Ein Fach „Spule am Drucker“ legt sie beim U1 nicht an. Mit einem echten U1 ist das nicht geprüft.

### Creality K2, K2 Plus und K2 Pro mit CFS

<!--{div .tip .warn tight}-->
**Teilweise an einem echten K2 geprüft.** Fächer, Farben und aktives Fach folgen Aufzeichnungen eines echten K2 (ein CFS, vier Spulen PLA ohne Chip). **Ungeprüft:** mehrere CFS gleichzeitig, Original-Creality-Spulen mit Chip (Hersteller, Restlänge, weitere Materialcodes), die Einheit der Restlänge und die Schichtanzeige. Zeigt das CFS keine Fächer: Unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> mit **Diagnose aufzeichnen** (nur Admins) aufzeichnen und die Datei über *Hilfe › Fehler melden* schicken.
<!--{/div}-->

- **Verbinden:** Typ **Klipper (Moonraker)**, Modell **Creality K2 (mit CFS)**, **Creality K2 Plus (mit CFS)** oder **Creality K2 Pro (mit CFS)**. Wie bei jedem Moonraker-Drucker trägst du die Adresse ein (ohne Port gilt 7125) und, falls verlangt, den API-Key. Die Suche *Im Netz suchen* erkennt das Modell, wenn „K2“, „K2 Plus“ oder „K2 Pro“ im Namen des Druckers steht. Das Heft „Installation und Einrichtung“, Kapitel 7, beschreibt die Schritte.
- **CFS anzeigen:** Funktion „Mehrere Fächer bei Klipper &amp; Creality“ einschalten (Standard aus). Das CFS erscheint dann unter *AMS* wie ein AMS, je vier Fächer eine Einheit („CFS 1“), mit Material und Farbe.
- **Das liest die App:** Druck, Fortschritt (wie die Anzeige am Drucker), Restzeit (aus der geschätzten Druckzeit der Datei), Düsendurchmesser, Temperaturen, die CFS-Fächer mit Farbe, Material und Hersteller und das Fach, das gerade liefert. Beim Fachwechsel zeigt die App das letzte Fach weiter, bis der Drucker das neue meldet. Die Schichtzahl gibt die App so weiter, wie der Drucker sie meldet. Am K2 blieb sie in den Aufzeichnungen lange bei 1. Verlass dich also nicht darauf.
- **Das fehlt noch:** Restmengen aus dem CFS zeigt die App nicht. Unbekannte Materialcodes zeigt die App als „Unbekannt“. Die Chips der Original-Creality-Spulen sind ungeprüft. Ohne lesbare Chipdaten ordnest du die Rollen den Fächern selbst zu. Die App steuert den Drucker nicht.
- **Abbuchung je Farbe** (Funktion „Creality: Verbrauch je Farbe abbuchen“, Standard an, braucht „Mehrere Fächer bei Klipper &amp; Creality“): Ohne Druckdatei und mit „Automatisch buchen“ zieht die App beim Druckstart den Verbrauch je Farbe von der Rolle im passenden CFS-Fach ab. **Farbe n im Slicer muss dem CFS-Fach n entsprechen** (Farbe 1 = Fach 1, Farbe 5 = erstes Fach der zweiten Einheit). Ordnest du die Farben im Slicer anders, bucht die App von der falschen Rolle. Ist ein Fach leer oder passt die Rolle nicht zu Sorte oder Farbe, bleibt der Druck unter „Druck erfassen“ stehen.
- **Rolle zuerst ins Lager:** Wie beim AMS legst du eine Rolle erst im Lager an und ordnest sie dann dem Fach zu (Kapitel 8).

### Raise3D Pro2 und Pro2 Plus (nur lesen)

<!--{div .tip .warn tight}-->
**Noch nicht an einem echten Gerät geprüft.** Die Anbindung folgt der Beschreibung der Schnittstelle des Druckers. Rückmeldung über *Hilfe › Fehler melden* hilft.
<!--{/div}-->

- Funktion „Raise3D Pro2 lokal anbinden (nur lesen)“ einschalten (*Einstellungen › Funktionen › Für Fortgeschrittene*, Standard aus). Am Drucker unter *Machine › Developer* „Enable Remote Access API“ einschalten und das Zugriffspasswort („Access password“) notieren.
- Dann unter *Einstellungen › Drucker &amp; Mehrfarb-Einheiten* den Typ „Raise3D Pro2 / Pro2 Plus (lokal, nur lesen)“ wählen, IP-Adresse eintragen und das Zugriffspasswort als Code. Das Passwort geht nie über die Leitung, nur eine Signatur.
- Die App zeigt Stand, Fortschritt, Schicht, Restzeit, beide Düsen, Bett und Dateinamen. Sie steuert nichts, schickt keine Dateien und holt die Druckdatei nicht.

### Zeitraffer

- Funktion „Zeitraffer“ (Standard aus): Während des Drucks sammelt die App Kamerabilder und macht daraus ein kurzes Video. Du siehst es beim Druck und in Telegram.
- Unter *Einstellungen › Drucker &amp; AMS* stellst du ein, wie viele Sekunden zwischen zwei Bildern liegen und wie viele Tage die Videos bleiben. Dort steht auch, was der Zeitraffer gerade macht, wie viel Platz er belegt und ob `ffmpeg` (das Videoprogramm) fehlt.
- Fehlen bei einer Aufnahme Kamerabilder, steht dort „Letzter Aussetzer“ mit Zeit und Anzahl, und am Ende nennt das Protokoll, wie viele von wie vielen fehlten. Die Angabe hält bis zum nächsten Neustart der App.
- **Zu welchem Druck gehört das Video?** Zu dem Druck, der während der Aufnahme lief. Ist er noch nicht gebucht, wartet das Video beim Druck und kommt beim Buchen an den Druck. Findet die App keinen passenden Druck oder hat die Aufnahme weniger als 10 Bilder, löscht sie die Bilder.
- **Scheitert die Umwandlung in ein Video,** behält die App die einzelnen Bilder im Datenordner unter `timelapse`. Beim Zeitraffer steht, woran es lag (zum Beispiel ein voller Datenträger) und in welchem Ordner die Bilder liegen. Sie bleiben so lange wie die Videos.
- Braucht `ffmpeg` im Container (`apt install -y ffmpeg`) und Speicherplatz.

### Sicherheit: Trockner, Notfall-Knopf, Rauchmelder

<!--{div .tip .warn tight}-->
**Auf eigene Gefahr:** Diese Funktionen schalten Steckdosen. Sie ergänzen einen Rauchmelder und deine Aufsicht und ersetzen beides nicht.
<!--{/div}-->

- **Filamenttrockner über Steckdose** (Standard aus): Dose unter *Einstellungen › Strom &amp; Steckdosen* als „Filamenttrockner“ zuordnen. Rollen „in den Trockner“, die Dose geht an und nach der eingestellten Zeit aus; das Trocknungsprotokoll bekommt den Strom dazu. ⚠ Eigene Filamenttrockner an einer Steckdose: Nicht an echtem Gerät geprüft.
- **Notfall-Knopf „Alle Drucker aus“** (Standard aus): Der Knopf *⛔ Notfall: alle Drucker ausschalten* auf der Drucker-Seite schaltet alle Drucker- und Trockner-Steckdosen sofort aus, auch wenn ein Drucker heiß ist oder gerade druckt. Danach nennt er jeden Drucker, der nicht aus ist, weil seine Steckdose nicht geschaltet hat oder er keine hat. Den schaltest du von Hand aus. ⚠ Notfall-Knopf „Alle Drucker aus“: Nicht an echtem Gerät geprüft.
- **Drucker aus- und einschalten** (Standard aus): Auf der Drucker-Seite bekommst du als Admin den Knopf *Drucker ausschalten* oder *Drucker einschalten* für die Steckdose, die du diesem Drucker zugeordnet hast. Die App fragt vorher nach. Ausschalten lehnt sie ab, solange der Drucker druckt, eine Mehrfarb-Einheit trocknet oder ein Heizer heiß ist. Kennt sie den Zustand des Druckers nicht, fragt sie ein zweites Mal, und du entscheidest. Warte vor dem Ausschalten, bis die Lüfter stehen. ⚠ Am echten Gerät lief bisher nur das Ausschalten eines Bambu Lab H2C. Einschalten über den Knopf und andere Drucker: Nicht an echtem Gerät geprüft.
- **Rauch-/Temperaturmelder** (Standard aus): Schlägt ein Melder in Home Assistant an, schaltet die App alle Drucker- und Trockner-Steckdosen aus und meldet sich sofort. Ist eine Steckdose gerade nicht erreichbar, versucht die App es weiter, schaltet sie ab, sobald sie antwortet, und meldet das. Antwortet ein Melder 10 Minuten lang nicht, bekommst du eine Meldung. Abgeschaltet wird dann nichts. Diese Meldungen lassen sich nicht abschalten; richte dafür einen Weg unter *Benachrichtigungen* ein (Kapitel 23). ⚠ Nicht an echtem Gerät geprüft. Das gilt für Melder und Steckdosen. Ersetzt keinen Rauchmelder!
- **Während eines Rauchalarms** geht jede Dose nur einmal aus: Schaltest du sie wieder ein, bleibt sie an. War der Melder mehr als 10 Minuten weg und meldet sich mit Alarm zurück, schaltet die App alles noch einmal aus. Solange der Alarm läuft, fragt sie vor jedem Einschalten, Heizen, Fortsetzen und Druckstart nach. Über Telegram und mit einem API-Schlüssel lehnt sie das ab. Fällt der Melder im Alarm aus, gilt die Sperre höchstens 24 Stunden. Der Notfall-Knopf geht immer.

### Werkstatt-Tablet

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/tab-tablet.jpg" alt="Bildschirmfoto (Tablet): Werkstatt-Tablet: die Drucker nebeneinander, oben Drucker · Warteschlange · Fächer; „Vollbild“ blendet die Leiste aus" style="max-height:85mm"><figcaption><span class="chip">Tablet</span>Werkstatt-Tablet: die Drucker nebeneinander, oben Drucker · Warteschlange · Fächer; „Vollbild“ blendet die Leiste aus</figcaption></figure>

<!--{/div}-->

Funktion „Werkstatt-Tablet“ (Standard aus), dann *Mehr › Werkstatt-Tablet*: eine große Ansicht für ein Tablet an der Wand mit Uhr, jedem Drucker mit Fortschritt, Restzeit, Endzeit, Schicht und Temperaturen, auf Wunsch mit Kamerabild (Knopf „Kamera an“), die Fächer mit Farbe und Rest (der Reiter heißt wie bei deinem Drucker: <i>AMS</i>, <i>CFS</i> oder <i>Fächer</i>) und die nächsten Drucke aus der Warteschlange. Oben liegen dazu <i>Druck erfassen</i>, <i>Ganze App</i> (verlässt die Ansicht) und <i>⎋ Abmelden</i>. Die Seite aktualisiert sich alle 10 Sekunden (der Reiter Warteschlange alle 30), der Bildschirm bleibt an (wenn der Browser es erlaubt); ein Knopf schaltet auf Vollbild. Das Kamerabild erscheint nur, solange der Drucker druckt oder pausiert, und wird höchstens einmal pro Minute erneuert. Nach 15 Minuten schaltet sich die Kamera von selbst aus, der Knopf heißt dann wieder „Kamera an“.

### Wandanzeige

Mit der Funktion „Wandanzeige“ (ab Werk aus) öffnest du unter *Mehr › Wandanzeige* eine große Ansicht für einen Bildschirm an der Wand. Sie zeigt jeden Drucker mit Namen, Stand, Fortschritt in Prozent, Restzeit und der Uhrzeit, zu der der Druck fertig ist. Während ein Druck läuft oder pausiert, zeigt sie einmal pro Minute ein Kamerabild. Die Seite aktualisiert sich alle 10 Sekunden selbst und hält den Bildschirm an. Mit der Taste F oder dem Knopf ⛶ schaltest du auf Vollbild.

Die Ansicht ist nur zum Lesen: Sie hat keine Knöpfe zum Steuern und keine Links. Sie ist nur nach der Anmeldung offen. Lege dafür am besten ein Konto mit der Rolle *Nur ansehen* an. Die Kamera schont die Drucker wie unter *Kamerabild schonen* beschrieben. Nicht an echten Druckern geprüft.

### Heiz-Warnung

Mit der Funktion „Heiz-Warnung“ (ab Werk aus) meldet dir die App, wenn mehrere Drucker gleichzeitig aufheizen. Beim Aufheizen ziehen Düse und Bett am meisten Strom, und eine Sicherung kann auslösen. Du stellst unter *Einstellungen › Strom & Steckdosen* ein, ab wie vielen Druckern gewarnt wird (Standard 3, mindestens 2). Du kannst zusätzlich eine Grenze in Watt setzen. Die Watt sind eine Schätzung: Hat der Drucker eine Steckdose mit Messung, zählt der gemessene Wert, sonst die Leistung aus den Druckereinstellungen.

Die Meldung kommt über deine Benachrichtigungen, einmal je Aufheizen. Die App schaltet dabei keinen Drucker ab und ändert nichts an den Druckern. Die Meldung kannst du unter *Benachrichtigungen* einzeln abschalten. Nicht an echten Druckern geprüft.

### Kamerabild schonen

Die Kamera mancher Drucker, vor allem der H2C, verträgt nur wenige Abrufe. Darum holt die App das Bild nicht für jeden Betrachter einzeln. Pro Drucker läuft immer nur ein Abruf; wer gleichzeitig zuschaut, bekommt dasselbe Bild. Zwischen zwei Abrufen liegen mindestens 10 Sekunden (Vorgabe, einstellbar). Das gilt für die Live-Ansicht, den Zeitraffer, das Foto am Druckende und den Telegram-Befehl `/bild`.

Unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> schaltest du das mit **Kamera schonen** ab (Standard an) und stellst den Abstand ein (1 bis 600 Sekunden).

- **Kamerabild auf der Druckerseite:** Unter der Zeichnung des Druckers holst du mit *Kamerabild* ein aktuelles Bild. Je nach Drucker dauert das bis zu einer Minute. Das Bild erscheint im gezeichneten Drucker an der Stelle der Druckfigur, *Groß ansehen* öffnet es in einem Fenster. Nach einer Minute kommt die Figur zurück, und der Knopf ist wieder frei. Klappt der Abruf nicht, steht der Grund daneben, und du kannst es nach 30 Sekunden erneut versuchen.
- **Pause nach Fehlern:** Antwortet die Kamera nicht, wartet die App 15 Sekunden, dann 30, 60 und so weiter bis höchstens 5 Minuten. Solange die Pause läuft, zeigt *Mehr › Status & Updates* eine gelbe Zeile „Kamera …“ mit der Restzeit und dem letzten Fehler.
- **Kamera testen:** Der Knopf *Kamera testen* unter *Einstellungen › Drucker &amp; AMS* hebt die Pause auf, damit du nach einer Korrektur der Adresse nicht warten musst. Das darf nur ein Admin.
- **Kamera nur als Live-Video:** Manche Drucker senden ihr Bild nur als Live-Video (WebRTC), zum Beispiel der Creality K2 und K2 Plus mit Original-Firmware. Das Bild gibt es dann nur auf einer eigenen Seite des Druckers (Port 8000). Layerholm kann daraus kein Standbild holen.
  - Statt eines Fehlers zeigt *Kamera testen* einen Hinweis und den Knopf *Live-Bild öffnen*. Er öffnet die Seite des Druckers in einem neuen Tab; dein Browser muss dafür im selben Netz sein. Den Knopf gibt es auch auf der Kachel des Druckers im Werkstatt-Tablet und auf der Druckerseite (Reiter *Drucker*). Du siehst ihn nur, wenn du die Druckeradresse sehen darfst.
  - Mit Community-Firmware (eine Firmware aus der Bastlerszene, z. B. OpenKlipper), die ein Standbild unter `/webcam/` anbietet, zeigt Layerholm das Bild wie bei anderen Klipper-Druckern. Erkennt Layerholm das Live-Video nicht, bleibt es ein Fehler; bei der K2-Familie nennt der Status dann den Tipp, `http://<Drucker>:8000/` im Browser zu öffnen.

<!--{/section}-->

<!--{section .kap #k7b}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Was beim Drucken entsteht: Emoji oder eigene Grafik

<!--{style="max-width:170mm"}-->
In der Drucker-Ansicht wächst während des Drucks ein Motiv Schicht für Schicht auf dem Bett, bei 100 % ist es vollständig zu sehen. Du wählst ein **Emoji** oder lädst eine **eigene Grafik** hoch. Es entsteht in der Farbe des Filaments, das gerade druckt (bei Farbwechseln mehrfarbig), oder in den Original-Farben.

<!--{div .pair style="grid-template-columns:70mm 1fr;align-items:center"}-->

<figure class="desk"><img src="../booklets/images/print-motif.jpg" alt="Bildschirmfoto (PC): Das Motiv wächst mit dem Druck. Hier zu 46 % fertig" style="max-height:80mm;object-fit:contain;background:none;border-color:var(--line)"><figcaption><span class="chip">PC</span>Das Motiv wächst mit dem Druck. Hier zu 46 % fertig</figcaption></figure>

Das Motiv stellst du unter <span class="ui">Einstellungen › Darstellung › Drucker &amp; AMS live</span> ein, bei <i>Das entsteht beim Drucken</i>. Es gilt für alle Drucker. Die Zeichnung zeigt auch, welche Düse gerade druckt und in welcher Farbe.

<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Emoji wählen

<p><span class="ui">Einstellungen › Darstellung › Drucker &amp; AMS live</span>: ein Emoji aus den Gruppen antippen (Gesichter, Tiere, Essen, Fahrzeuge …) oder ein eigenes ins Feld „Eigenes Emoji einfügen“ kopieren. Darunter <i>In Filamentfarbe</i> oder <i>Original-Farben</i>.</p>

<!--{/div}-->

<!--{div}-->

### Eigene Grafik

*📂 Grafik hochladen*: am besten ein **PNG mit transparentem Hintergrund**, ein Motiv mit klarem Umriss, mindestens 300 × 300 Pixel, z. B. das eigene Logo. JPG, WebP, GIF und SVG gehen auch; ohne Transparenz druckt die App den rechteckigen Hintergrund mit. Hochladen darf nur ein Admin. In Filamentfarbe werden helle Stellen hell und dunkle dunkel schattiert.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k8}-->

<!--{div .keep}-->

## 8. AMS live

<!--{.lead}-->
Zeigt, was in jedem AMS-Fach steckt: Material, Farbe, Rest in % und g, Temperatur und Feuchte. Die laufende Rolle dreht sich, der Filamentweg zum Druckkopf leuchtet.

<!--{div .pair}-->

<figure class="desk tall"><img src="../booklets/images/desk-ams-h2c.jpg" alt="Bildschirmfoto (PC): H2C: zwei AMS 2 Pro und ein AMS HT (trocknet) nach Düse geordnet: links die linke, rechts die rechte Düse, unten die Filamentweiche" style="max-height:98mm; object-view-box: inset(38% 8% 0 8%)"><figcaption><span class="chip">PC</span>H2C: zwei AMS 2 Pro und ein AMS HT (trocknet) nach Düse geordnet: links die linke, rechts die rechte Düse, unten die Filamentweiche</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-ams-p1s.jpg" alt="Bildschirmfoto (Handy): P1S mit AMS" style="max-height:98mm"><figcaption><span class="chip m">Handy</span>P1S mit AMS</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Die Zeichnungen der App

Layerholm zeichnet jedes Gerät selbst, ohne Herstellerfotos. Du siehst damit auf einen Blick, welche Spule wo steckt und wo das Filament hinläuft.

<!--{div style="margin:2mm 0 3mm"}-->

<img src="../booklets/images/drawing-ams.jpg" alt="Zeichnung der AMS-Einheiten mit Rollen und Füllstand" style="width:100%;border:0.3mm solid #dde2e6;border-radius:2mm;display:block">

<!--{.small style="margin:1.5mm 0 0;color:var(--muted)"}-->
Die AMS-Zeichnung aus *AMS live* (PC). Das Bild zeigt ein Beispiel mit zwei AMS 2 Pro und einem AMS HT. Die App zeichnet beliebig viele Einheiten, mit Füllstand, Feuchte und dem Weg zur Düse. An ihr siehst du, welches Fach du für den nächsten Druck nimmst.

<!--{/div}-->

<!--{div style="margin:3mm 0"}-->

<img src="../booklets/images/drawing-cfs.jpg" alt="Zeichnung des CFS mit Rollen und Füllstand" style="width:135mm;border:0.3mm solid #dde2e6;border-radius:2mm;display:block">

<!--{.small style="margin:1.5mm 0 0;color:var(--muted)"}-->
Creality K2, K2 Plus und K2 Pro mit dem CFS (Spulenkasten) obendrauf, so zeichnet die App sie unter *Einstellungen › Drucker &amp; AMS* und auf der Druckerseite. Die vier Spulen tragen die Farben der Fächer. Meldet der Drucker keine Fächer, nimmt die App Standardfarben; die Farben im Bild sind ein Beispiel. **Teilweise geprüft:** Fächer und Farben folgen Aufzeichnungen eines echten K2 (Kapitel 7).

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Bedienung

- **Live**: was der Drucker meldet. **Liste**: Belegung laut App (geht auch ohne Drucker).
- **Am PC** (und am Tablet quer) stehen die Einheiten im Raster nebeneinander, so viele je Reihe, dass die Zeichnung am größten erscheint; ändert sich die Fenstergröße, ordnet die App sie neu an. Die Gehäuse einer Reihe stehen oben auf einer Linie, auch wenn eines gerade trocknet. Jede Spalte hat ihre eigene Leitung, alle laufen unten in die Filamentweiche oder direkt in den Druckkopf. Bei zwei Düsen stehen die Einheiten der linken Düse links und die der rechten Düse rechts, der Druckkopf in der Mitte. Am Handy und am Tablet hochkant stehen die Einheiten untereinander, die der rechten Düse oben.
- Geladene Rollen sind farbig bis in ihre Düse verfolgt. Bei Druckern mit zwei Düsen zeigt der Titel jeder Einheit, an welcher Düse sie hängt.
- Rolle antippen: **wechseln** (neue Rolle wählen, alte zurück ins Lager oder verbraucht), Restgewicht anpassen, mit der Waage wiegen (wenn eine verbunden ist), herausnehmen, bearbeiten. Beim Wechseln steht die gleiche Sorte oben in der Auswahl. Leeres Fach antippen: Rolle einlegen.
- **Erst ins Lager, dann ins Fach:** Eine Rolle muss schon im Lager stehen, bevor du sie einem Fach zuordnest. Das gilt auch fürs Creality CFS. Liegt keine freie Rolle im Lager, zeigt die Liste „Rolle für …“ den Hinweis „Die Rolle muss erst ins Lager“ mit dem Knopf **Rolle einbuchen**; er öffnet das Lager.
- **Wechsel von Hand bleibt:** Hast du die Rolle in der App gewechselt, legt der Chip-Abgleich die alte nicht wieder zurück, solange der Drucker im Fach denselben Chip meldet (Funktion „AMS: Wechsel von Hand bleibt“, Standard an). Die Live-Ansicht übernimmt Änderungen innerhalb eines Taktes, auch wenn sie von einem anderen Gerät kommen. Das Fach „Spule am Drucker“ steht dort auch, wenn es leer ist; ein Tipp legt eine Rolle ein.
- Beim **Herausnehmen** ist „Danach gleich eine neue Rolle in dieses Fach legen“ angehakt. Dann kommt direkt die Auswahl.
- Ist ein Fach bei Drucker und App verschieden belegt (leer oder voll, anderes Material), ist es rot markiert. Die Ansicht zeigt den Rest, den du in der App eingetragen oder gebucht hast. Das AMS schätzt ihn nur. Weichen beide deutlich ab, wählst du darunter „App-Wert behalten“ oder „AMS-Wert übernehmen“.
- Bambu-Rollen werden am Chip erkannt und wandern beim Umstecken automatisch mit.
- **Fach am Drucker einstellen** (Funktion „AMS-Fach vom Handy einstellen“, ab Werk aus, auf eigene Gefahr): Weicht ein Fach ohne Bambu-Chip von der App ab, schickst du Material, Farbe und Temperaturbereich an den Bambu-Drucker. Das passiert nur auf deinen Knopfdruck. Nicht an einem echten Gerät geprüft.

<!--{/div}-->

<!--{div}-->

### Gezeichnete Varianten

- AMS 2 Pro, AMS HT, AMS (1. Generation)
- AMS + Sunlu-Heizhaube (Anzeige mit Temperatur/Feuchte)
- AMS lite und AMS lite + Sunlu Heater (A1 / A1 mini / A2L)
- AMS 3H oben auf dem H3C, AMS 3P auf dem P3C
- Das große AMS 3H gibt es nur am H3C, das AMS 3P nur am P3C, je Drucker eines. Passt ein angelegter Eintrag nicht zum Drucker, nennt ihn die App auf den Seiten *AMS* und *Drucker* mit dem Knopf *Zum Eintrag*. Dort löschst du ihn oder ordnest ihn dem richtigen Drucker zu. Im Bild stehen beim großen AMS die ungeraden Fächer vorn und die geraden hinten (beim 3H nicht an echtem Gerät geprüft).
- **Filamentweiche** (H2-Serie): Mit Weiche kann jedes AMS beide Düsen beliefern. Die App zeichnet sie, wenn sie unter *Einstellungen › Drucker &amp; AMS* auf „ja“ steht, der Drucker sie meldet oder die App sie an einem Ladeweg erkennt.

An echten Geräten geprüft sind AMS 2 Pro und AMS HT. Die anderen Varianten sind ungeprüft.

Die AMS legt die App selbst an, sobald der Bambu-Drucker sie meldet (mit Typ und Fächern), ebenso fehlende externe Spulen. Voraussetzung ist die Funktion „Mehrfarb-Einheit automatisch erkennen“. Sie heißen wie in Bambu Studio A, B, C, zum Beispiel „AMS 2 Pro A“. Variante (etwa mit Sunlu-Haube) und Namen änderst du je Einheit unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> beim Drucker.

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Ersatzrolle:** Wechselt der Drucker mitten im Druck auf eine Rolle gleicher Sorte in einem anderen Fach (z. B. vom AMS 2 Pro ins AMS HT), teilt die App den Verbrauch. Reichte der bekannte Rest der ersten Rolle nicht oder meldet der Drucker, dass das Filament ausgegangen ist, steht sie danach auf 0 und die Ersatzrolle bekommt den Rest. Sonst teilt die App nach dem Druckfortschritt und lässt den Rest auf der ersten Rolle. Kennt sie den Rest nicht, fragt der Verlauf, ob die Rolle leer ist. Tauschst du die Rolle im selben Fach, ordne die neue Rolle in der App dem Fach zu. Hat der Drucker dafür pausiert, teilt die App ab dem Stand der Pause, auch wenn du die Rolle erst später einträgst. Änderst du die Zuordnung im Fach, aus dem gerade gedruckt wird, ohne Pause, gilt das als Korrektur: Der ganze Druck zählt für die neue Rolle. Am externen Halter und nach einer Zeit ohne App oder Verbindung teilt die App immer. Im Druckverlauf steht dann „Ersatzrolle übernommen“. An echten Geräten noch nicht geprüft.

**Gleiche Rollen in mehreren Fächern:** Die App bucht auf das Fach, aus dem der Drucker druckt, spätestens beim Ende des Drucks. Meldet der Drucker kein Fach, steht beim Druck „Rolle geraten“. Tippe dann unter <span class="ui">Drucker › Verlauf</span> auf den Druck und wähle die Rolle. Eine selbst gewählte Rolle ändert die App nicht. Mit einem nachgestellten Bambu-Drucker geprüft, an einem echten Gerät noch nicht.
<!--{/div}-->

<!--{div .tip tight}-->
**Neue Rolle im AMS HT vortrocknen, danach umlegen:** Die neue Rolle wie jede andere ins AMS HT legen (Rollenkarte › *Ins AMS legen*). Wird die Rolle im normalen AMS während des Drucks leer und der Drucker wechselt selbst, teilt die App den Verbrauch auf (siehe oben). Trägst du selbst eine andere Rolle in ein Fach ein, aus dem der laufende Druck schon gedruckt hat, fragt die App, ob die Rolle von Anfang an drin war. Steckst du die Rolle danach ins normale AMS um, tippe dort das Fach an › **Rolle aus AMS HT hierher umlegen**. Der Knopf erscheint, sobald die gleiche Sorte in einem anderen Fach steckt. Die alte Rolle kommt zurück ins Lager oder wird mit *Ist verbraucht* ausgebucht. Bambu-Rollen mit Chip wandern sogar von selbst mit.
<!--{/div}-->

<!--{div .tip tight}-->
**Trocknen:** Läuft eine Trocknung (AMS HT oder AMS 2 Pro), zeigt die Grafik Wärmewellen, Temperatur und Restzeit. Bei der Sunlu-Haube zeigt sie ab 40 °C Wärmewellen, meldet und protokolliert aber nichts. Ist eine Trocknung von mindestens 20 Minuten fertig, kommt eine Meldung mit der Dauer. Misst eine Steckdose den Strom, steht auch die kWh-Zahl darin.

Als getrocknet trägt die App nur Rollen ein, die mindestens 90 % der Zeit im Fach lagen. Wer später dazukam oder zwischendurch herausgenommen wurde, steht in der Meldung mit dem Grund, zum Beispiel „nur x von y Min. im Fach (mindestens 90 % nötig), nicht eingetragen“. Den Strom teilt die App auf die eingetragenen Rollen auf; ist keine dabei, schreibt sie kein Trocknungsprotokoll.
<!--{/div}-->

<div class="tip"><b>Die App fragt nach, wenn Drucker und Liste auseinanderlaufen</b> (Funktion „AMS: Belegung vom Drucker übernehmen“, Standard an). Zugeordnet oder geändert wird nie ohne deine Antwort. Die Fragen erscheinen auf der AMS- und der Drucker-Seite, nicht als Nachricht.
    <ul>
      <li><b>„Rolle aus dem AMS genommen?“</b> Der Drucker meldet ein Fach seit einer Minute leer, die App führt dort noch eine Rolle. Du siehst Hersteller, Material, Farbe, Rest und Fach. Antworte „Nein, sie steckt noch drin“ oder „Ja, herausgenommen“ und wähle dann, wohin die Rolle kommt: Lagerort, Trockner (ein Lagerort) oder verbraucht. Mit „Später“ schließt du das Fenster; die App fragt erst wieder, wenn du sie neu lädst. Ein „Nein“ merkt sich die App auch über einen Neustart, bis der Drucker etwas anderes meldet.</li>
      <li><b>„Rolle im AMS erkannt“:</b> Im Fach steckt eine Rolle ohne Chip, die App führt das Fach leer. Sie schlägt bis zu acht ähnliche Rollen aus dem Lager vor. Ein Tipp ordnet zu; „Nicht übernehmen“ lässt alles und fragt für dieselbe Rolle nicht noch einmal, auch nach einem Neustart. Passt keine, legst du sie mit <b>Andere Rolle anlegen</b> (ohne Vorschläge: <b>Rolle anlegen</b>) direkt aus der Frage an, dann liegt sie gleich in diesem Fach.</li>
      <li>Bambu-Rollen mit Chip löst das nicht aus.</li>
    </ul></div>

### Mehrere Fächer bei Klipper und Creality

Funktion „Mehrere Fächer bei Klipper &amp; Creality“ (Standard aus): **Happy Hare MMU** (Mehrfarb-Zusatz für Klipper), **Toolchanger** (mehrere Extruder) und **Creality CFS** erscheinen unter *AMS* wie ein AMS, je 4 Fächer eine Einheit mit dem Namen CFS, MMU oder Toolchanger. Heißt eine alte Einheit noch „AMS Lite“, änderst du Typ und Name unter *Einstellungen › Drucker &amp; AMS*. Rollen ordnest du den Fächern zu wie gewohnt, gebucht wird je Fach. Bei Toolchangern kennt Klipper das Material nicht, darum ordnest du die Rollen in der App zu. Das CFS des **Creality K2** zeigt Material und Farbe je Fach; Einrichtung in Kapitel 7.

<!--{/section}-->

<!--{section .kap #k9}-->

<!--{div .keep}-->

## 9. Drucke erfassen und Verlauf

<!--{.lead}-->
Jeder Druck zieht das Filament von den richtigen Rollen ab und bekommt Kosten (Filament, Strom, Verschleiß des Druckers). Im besten Fall passiert das von selbst.

<div class="tabs"><span><i>●</i>Drucker</span><span><i>●</i>Druck erfassen</span><span><i>●</i>Verlauf</span><span><i>●</i>Warteschlange</span></div>

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-new.jpg" alt="Bildschirmfoto (PC): „Druck erfassen“: oben „Vom Drucker“, jede Karte sagt, warum der Druck nicht automatisch gebucht wurde"><figcaption><span class="chip">PC</span>„Druck erfassen“: oben „Vom Drucker“, jede Karte sagt, warum der Druck nicht automatisch gebucht wurde</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-history.jpg" alt="Bildschirmfoto (Handy): Verlauf mit Kosten"><figcaption><span class="chip m">Handy</span>Verlauf mit Kosten</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### So läuft ein Druck ab

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Druck am Drucker starten**, wie immer. Sonst nichts tun.
1. Die App holt die Druckdatei vom Drucker, erkennt die Rollen, zieht das Filament ab und bucht den Druck sofort (Bedingungen: siehe unten „Wann bucht die App selbst?“). Reicht eine Rolle nicht, kommt eine Warnung. Bei Klipper, OctoPrint und PrusaLink holt sie den G-Code (die Befehlsdatei für den Drucker) und behält davon nur die Slicer-Angaben, Druckzeit, Filament (Meter/Gramm je Extruder), Material, Farbe und Vorschaubild; erkannt werden PrusaSlicer, OrcaSlicer, SuperSlicer, Cura und binärer G-Code (.bgcode). Die App bucht von der Rolle im Fach „Spule am Drucker“ ab.
1. **Abbruch:** Das Filament wird auf den erreichten Anteil korrigiert, Ergebnis „Fehldruck“. Weiß die App nicht, wie weit der Druck kam, bleibt die volle Menge gebucht und du trägst den echten Verbrauch ein.
1. **Ende:** echte Druckzeit, gemessener Strom und ein Kamerabild kommen an den Druck. Selbst gebuchte Drucke stehen gleich im **Verlauf**; oben steht dann z. B. „1 Druck zu bewerten“, und die rote Zahl am Reiter *Verlauf* zählt diese Drucke. Das Bild der Platte aus der Druckdatei speichert die App beim Buchen mit; es steht im Verlauf und neben dem Kamerafoto, und ohne Kamera schickt sie es mit der Telegram-Meldung.
1. **Bewerten:** *Gut*, *Mängel*, *Teilweise* (z. B. 6 von 8 gut) oder *Fehldruck* mit Grund. *Mängel* heißt brauchbar, aber nicht perfekt (z. B. Überhänge), und zählt als gelungen. In der App geht alles davon, per Telegram-Knopf nur *Gut*, *Mängel* oder *Fehldruck*. In der App prüfst du dabei die Rollen (falsche änderst du dort, die App bucht um) und legst mit „+ Neuer Grund“ eigene Fehlergründe an. Solange ein Druck läuft, steht er unter <span class="ui">Drucker › Verlauf</span> oben als **läuft**. Die Meldung am Ende heißt „Druck fertig, bitte bewerten“.
1. **Ende nicht gesehen:** Endet ein Druck, während die App aus ist, meldet sie das und bittet um eine Bewertung. Prüfe dann die gebuchte Menge. Bis du bewertet hast, zeigt die App ihn als „noch nicht bewertet“: In Erfolgs- und Fehlerquoten zählt er weder als gelungen noch als Fehldruck, Verbrauch, Kosten und Druckzeit zählen mit. Bei Klipper liest die App vorher den Verlauf von Moonraker: Nennt genau ein Eintrag dieselbe Datei und dieselbe Startzeit, übernimmt sie Ergebnis und verbrauchtes Filament (an keinem echten Drucker erprobt). Ist der Drucker aus oder nicht erreichbar, wartet sie. Kann sie zwei Drucke mit demselben Dateinamen nicht unterscheiden, bucht sie den zweiten erst, wenn du ihn selbst erfasst.
   - **Bekannte Grenze:** Setzt du am Drucker den Verlauf zurück, kann er die Nummer eines Drucks neu vergeben. Druckst du dann dieselbe Datei noch einmal, während die App aus ist, fehlt dieser zweite Druck in zwei Fällen: Er läuft innerhalb von 7 Tagen komplett durch, oder auch das Ende des ersten Drucks fällt in diese Zeit. Die App meldet dazu nichts. Erfasse den Druck dann selbst unter **Drucker › Druck erfassen**.

### Wann bucht die App selbst, und wann landet ein Druck unter „Druck erfassen“?

Automatisch gebucht wird, wenn **alle drei** Bedingungen stimmen (Ausnahme: Creality mit CFS bucht auch ohne Druckdatei nach dem Verbrauch je Farbe, wenn „Creality: Verbrauch je Farbe abbuchen“ und „Mehrere Fächer bei Klipper & Creality“ an sind):

- Die **Druckdatei** konnte beim Start vom Drucker geholt werden (Einstellung „Druckdatei beim Start vom Drucker holen“).
  Bei Bambu liest die App nur die SD-Karte oder den USB-Stick des Druckers. An den internen Speicher kommt sie nicht. Meldet die App keine Datei, wähle im Slicer beim Senden den externen Speicher und schalte am Drucker in den Druckoptionen „Store Sent Files on External Storage“ ein, falls es den Schalter gibt. ⚠ Nach Angaben anderer Projekte beschrieben, nicht an echten Druckern geprüft.
- **Jedes Filament** der Datei lässt sich eindeutig einer Rolle zuordnen, meist der Rolle, die im passenden AMS-Fach oder als „Spule am Drucker“ eingetragen ist. Eine Rolle in einer anderen Farbe als in der Datei nimmt die App nicht von selbst, außer der Drucker meldet genau ihr Fach. Nennt er das Fach erst im Druck, bucht sie dann.
- Die Einstellung **„Druck beim Start automatisch buchen“** ist an (*Einstellungen › Drucker &amp; AMS*).

Sonst steht der Druck unter **Drucker › Druck erfassen** oben im Abschnitt **Vom Drucker**. Jede Karte sagt in einem Kasten „Nicht automatisch gebucht: …“, warum, z. B. „für Filament 2 ist keine passende Rolle eingetragen“, „die Rolle ist nicht eindeutig“, „die Druckdatei konnte nicht vom Drucker geholt werden“, „Automatisch buchen ist in den Einstellungen aus“, „Die Druckdatei nennt über 5 kg Filament“ oder „der Druck lief, als die App nicht lief“.

Wo es geht, führt ein Knopf zur Lösung: **Rolle zuordnen** öffnet die AMS-Fächer, **Einstellung öffnen** springt zur passenden Einstellung. Danach erfasst du den Druck mit einem Tipp; die Rollen sind vorbelegt, der fertige Druck steht dann im *Verlauf*.

Ein Druck, den du nicht erfassen willst, fliegt mit dem Papierkorb-Knopf (verwerfen) raus. Die rote Zahl am Reiter *Druck erfassen* zählt die Drucke vom Drucker, die noch zu erfassen sind. Ist vom Drucker nichts offen, steht dort nur eine kurze Zeile. Darüber listet „Schon gebucht“ die Drucke, die die App selbst gebucht hat und die noch laufen oder zu bewerten sind, ein Tipp führt in den Verlauf.

**Hotend beim Buchen:** Die App schlägt das Hotend vor, das am Platz der Datei sitzt. Meldet der Drucker die Seriennummer des Hotends (H2C), nimmt sie genau dieses, auch wenn mehrere gleiche Hotends im Wechsler stecken. Ist die Nummer noch keinem Hotend zugeordnet, sagt der Hinweis, welches dort saß.

### Selbst erfassen

Unter *Druck erfassen*, Abschnitt **Selbst erfassen**, geht es auch ohne Drucker-Verbindung: Druckdatei aus dem **Druckordner** wählen (Kapitel 10) oder eine **3MF-Datei** hochladen. Die App liest Gramm, Zeit und Farben aus der Datei. Du kannst auch alles von Hand eintragen. Hast du mehrere Drucker, wählst du aus, auf welchem der Druck lief. Drucke anderer Hersteller ohne Verbindung trägst du von Hand ein. Aus gelungenen Drucken mit echter Druckzeit lernt die App, wie weit die Zeit aus dem Slicer danebenliegt (ab drei Drucken, je Material). Erfasst du ohne Druck vom Drucker, bietet sie den Erfahrungswert zum *übernehmen* an.

**Ohne Gramm:** Speicherst du einen Druck, bei dem die Gramm fehlen, fragt die App nach. Sagst du Ja, speichert sie den Druck ohne Abbuchung. Später trägst du das Filament nach: *Drucker › Verlauf*, Druck antippen, unter **Filament nachtragen** Rolle und Gramm wählen, speichern. Die App bucht die Menge von der Rolle ab. „Rückgängig“ im Hinweis bucht sie zurück.

**Grenzen und Doppelklick:** Mengen liest die App wie Beträge („1.000“ = 1000 g); Unlesbares wird abgelehnt statt still als 0 gebucht. Erlaubt sind höchstens 20 kg je Rolle (über alle Positionen), eine Druckzeit bis 30 Tage, höchstens 10 000 Kleinteile, ein Name bis 200 Zeichen und ein Datum bis höchstens morgen. Dieselben Grenzen gelten, wenn du einen Druck im Verlauf änderst. Einen älteren Eintrag darüber kannst du weiter bearbeiten, solange du den Wert selbst nicht anfasst. Kommt dieselbe Eingabe kurz hintereinander zweimal an (Doppelklick), bucht die App nur einmal. Der zweite Versuch meldet „Das wurde gerade schon gebucht …“; dann erst in der Liste nachsehen.

### Wofür war der Druck?

Jeder Druck ist zunächst privat (nur Kosten). Gehört er zu einem Projekt, wählst du es beim Erfassen. **Für Druckwunsch** verbindet den Druck mit dem Wunsch eines Gasts: Der Druck kommt ins Projekt des Wunsches, auch ein Fehldruck. So steht am Wunsch, was er bisher gekostet hat (Kapitel 14). Ein Wunsch darf aus mehreren Drucken bestehen; als gedruckt gilt er mit dem Haken „Wunsch ist fertig“ oder wenn alle Teile gezählt sind. Gibst du beim Erfassen „Teile auf der Platte“ an, zählt die App die guten Teile am Wunsch mit. Den Haken setzt du auch nachträglich im Verlauf (Druck antippen). Nur bei „Ich verkaufe“ gibt es den Zweck „Verkauf“: Dann kommt die Marge drauf, die des Projekts, sonst die aus <span class="ui">Einstellungen › Preise für die Berechnung › Marge bei Verkauf</span>, und der Verkaufspreis („VK“) steht beim Druck. Den Zweck änderst du auch später: <span class="ui">Drucker › Verlauf</span>, Druck antippen, Feld *Zweck*. Im Preisvorschlag des Projekts rechnet die App die Kosten aller Drucke und die Marge nur auf die Verkaufs-Drucke.

<!--{div .pair style="grid-template-columns:1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-history.jpg" alt="Bildschirmfoto (PC): Verlauf: Drucke, Kosten, Fehldruck-Quote" style="max-height:95mm"><figcaption><span class="chip">PC</span>Verlauf: Drucke, Kosten, Fehldruck-Quote</figcaption></figure>

<!--{/div}-->

### Rückverfolgung je Teil

Im Dialog eines Drucks öffnet **Rückverfolgung** eine Seite mit Drucker, Rollen samt Charge, Kauf und Trocknung, Düse, Platte, Wartung vor dem Druck, Projekt und Person. Du kannst sie als Text kopieren (Funktion „Rückverfolgung je Teil“).

### Druckstatistik

*Mehr › Auswertung › Druckstatistik*, jeder Reiter einzeln abschaltbar:

- **Zeitraum**: Druckstunden, Filament, Kosten, offene Projekte und Warteschlange, als Säulen je Tag, Monat oder Jahr, wahlweise für einen Drucker. Oben wählst du den **Zeitraum**: *Aktueller Monat*, *Letzter Monat*, *Letzte 6 Monate* (Vorgabe), *Letzte 12 Monate*, ein *Jahr* (dann auch ein einzelner Monat daraus) oder *Alles*. Die Wahl gilt auch für *Ausgaben & Verbrauch* und *Ausgaben* (Kapitel 15).
- **Sterne am Druck:** Im Dialog eines Drucks (*Drucker › Verlauf*, Druck antippen) vergibst du 1 bis 5 Sterne. Die Liste zeigt sie in der Zeile. Über der Liste filterst du nach Mindeststernen und nach Material und Farbe, zum Beispiel „PETG Weiß“ ab 4 Sternen. Unter *Einstellungen › Funktionen* („Drucke mit Sternen bewerten“) schaltest du das ab.
- **Galerie** der fertigen Drucke: alle Fotos vom Druckende, filterbar nach Projekt und Material, auf Wunsch <i>nur gelungene</i>. Auch der Druck-Verlauf zeigt das Foto vom Druckende (sonst die Vorschau aus der Datei).
- **Modelle:** Verlauf je Modell („Nochmal drucken“, wie oft, gelungen, Gramm, Kosten, mit welcher Rolle) und ein **Druckprofil** je Modell: Rolle, Platte, Temperaturen und Notizen, die funktionieren.
- **Drucker &amp; Fehldrucke:** Kosten je Stunde und kg, Fehldrucke, Auslastung, Druckzeit gegenüber dem Slicer, verbrauchte Lebensdauer, und welche Sorten am häufigsten Fehldrucke haben.
- **Je Person** (Funktion „Verbrauch je Person“, ab Werk aus, mit „Für Freunde und Bekannte“ an): Drucke, Filament und Kosten je Person.

### Spülung und Wischturm

Die Funktion ist ab Werk aus: *Einstellungen › Funktionen › Spülung und Wischturm*. Beim Erfassen liest die App aus der Druckdatei, wie viel Filament in Farbwechsel und Wischturm ging, und zeigt Gramm und Euro je Monat, Drucker und Material, im Rückblick und in der CSV. Fehlen die Angaben in der Datei, steht „nicht bekannt“, und du kannst die Gramm eintragen. ⚠ Nicht mit echten Druckern geprüft.

### Etikett fürs fertige Teil

Im Druck **Etikett fürs Teil**: ein QR-Aufkleber 62 × 29 mm mit Name, Material, Farbe, Datum, Düsentemperatur und Druckplatte. Wer ihn scannt, landet direkt bei diesem Druck. Das hilft bei Ersatzteilen, die du später nachdrucken willst.

<!--{/section}-->

<!--{section .kap #k10}-->

<!--{div .keep}-->

## 10. Druckordner, Warteschlange und Druckarchiv

<!--{.lead}-->
Die Warteschlange sagt dir, was als Nächstes gedruckt wird und auf welchem Drucker. Mit zwei Druckern hilft das mehr als mit einem.

- Je geplantem Druck zeigt sie, welcher Drucker die nötigen Farben gerade geladen hat und wann er dort ungefähr fertig wäre. Ist der Druck gedruckt, hakt sie ihn selbst ab.
- **Im Slicer öffnen** öffnet eine geslicte Datei fertig in Bambu Studio, OrcaSlicer oder PrusaSlicer. Danach tippst du auf „Drucken“. Der Link gilt 30 Minuten und nur für diese Datei.
- **Geslicte Datei hochladen** (Warteschlange) nimmt `.3mf`, `.gcode` und `.bgcode` direkt an. Legst du Dateien in den Ordner **Warteschlange** im Druckordner, holt die App sie in etwa 30 Sekunden. Kann sie eine Datei nicht lesen, hängt sie `.fehler` an den Namen und meldet es.
- Der Zeitplan schätzt je Drucker Start und Ende aus der Slicer-Zeit, mit 5 Minuten zum Abräumen. Er nimmt bevorzugt einen Drucker, der das Filament geladen hat, sonst steht dort „Filament wechseln“.
- Klipper und OctoPrint bekommen eine `.gcode`-Datei, PrusaLink auch `.bgcode`, auf Wunsch direkt: **An … senden** (nur wenn der Drucker frei ist und du bestätigst, dass das Druckbett frei ist).
- Im Druckarchiv steht **In die Warteschlange**, wenn dort eine druckbare geslicte Datei liegt.
- Ist das direkte Senden eingeschaltet (siehe unten), findest du im Druckarchiv und in der Modell-Bibliothek auch **Direkt drucken …**.

<!--{style="margin-top:2mm"}-->
### Der Druckordner und das Netzlaufwerk

Installierst du mit dem Skript unter Linux oder Proxmox, richtet Layerholm eine Netzwerkfreigabe ein, falls noch kein SMB-Server läuft (Adresse und Benutzer zeigt das Installationsskript am Ende; das Passwort steht dort nicht, der genannte Befehl zeigt es an). Am PC verbindest du sie einmal als Netzlaufwerk (*Explorer › Dieser PC › Netzlaufwerk verbinden*, z. B. `\\192.168.1.50\druckdateien`). Die Freigabe zeigt auf den **Druckordner** der App. Unter Windows und Docker liegt der Ordner auf dem Rechner der App. Unter Home Assistant erreichst du ihn mit der Samba-App (früher Add-on) als `\\<Rechner>\share\layerholm` (Heft „Installation und Einrichtung“, Kapitel 14). Über den Druckordner kommen geslicte Dateien in die App:

- **Wofür du es brauchst:** Drucke **einplanen** (Warteschlange, Projekte) und Drucke **von Hand erfassen**, wenn der Drucker nicht verbunden ist. In Bambu Studio: Platte slicen › *Datei › Exportieren › Geslicte Druckplatte exportieren* › im Druckordner in den Ordner **Warteschlange** (einplanen) oder **Drucke** (erfassen) speichern (in anderen Slicern genauso).
- **Wofür du es nicht brauchst:** das eigentliche Drucken. Ist der Drucker verbunden, holt sich die App die Druckdatei beim Start selbst vom Drucker. Gedruckt wird wie gewohnt aus deinem Slicer (Bambu Studio, PrusaSlicer, OrcaSlicer …) oder über die Oberfläche des Druckers.
- **Druckarchiv:** Die App hebt gedruckte Dateien auf, bis zur eingestellten Größe (ab Werk 2000 MB; die ältesten fallen zuerst raus). *In den Druckordner* legt sie in den Ordner **Drucke**, von dort im Slicer öffnen und erneut drucken.

<!--{div .flow}-->

<!--{div tight}-->
**1 · Slicen**Im Slicer, Datei in den Druckordner exportieren
<!--{/div}-->

<!--{div tight}-->
**2 · Einplanen**Projekt › *+ Datei* (mit Anzahl) oder Archiv › *In die Warteschlange* (1 Stück)
<!--{/div}-->

<!--{div tight}-->
**3 · Passt auf …**App zeigt, welcher Drucker die Farben geladen hat und frei ist
<!--{/div}-->

<!--{div tight}-->
**4 · Drucken**Aus dem Slicer an diesen Drucker schicken, nur wenn er frei ist
<!--{/div}-->

<!--{div tight}-->
**5 · Abhaken**App erkennt den Druck am Namen: „läuft gerade“, danach −1 oder erledigt
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{div .pair .short style="--qh:52mm"}-->

<figure class="desk"><img src="../booklets/images/desk-queue.jpg" alt="Bildschirmfoto (PC): Warteschlange mit Material und Druckerwahl"><figcaption><span class="chip">PC</span>Warteschlange mit Material und Druckerwahl</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-queue.jpg" alt="Bildschirmfoto (Handy): Warteschlange"><figcaption><span class="chip m">Handy</span>Warteschlange</figcaption></figure>

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Warteschlange

- Je Druck: Anzahl, Zeit, benötigte Materialien und Farben.
- Je Drucker: ✓ *alles geladen, kann los*, ✓ *Filament da, druckt gerade noch*, *läuft gerade (63 %)*, *Drucker pausiert*, *Drucker meldet einen Fehler* oder ✗ *fehlt: PETG*. Ist der Drucker aus und keine passende Rolle eingetragen, steht dort *Stand unbekannt*.
- **Passender Drucker:** Die App prüft auch die Düse (Datei gegen verbaute Düse) und empfiehlt je Eintrag einen Drucker. Oben steht, wann alles Geplante ungefähr fertig wäre.
- **Material beim Start:** Braucht ein gestarteter Druck ein Material, das in keinem Fach des Druckers steckt, kommt sofort eine Warnung (Funktion „Materialprüfung beim Start“).
- **Reicht die Rolle?** Steckt die Farbe im AMS, aber laut Restgewicht ist zu wenig drauf, steht dort ⚠ *reicht nicht: braucht 200 g, Rest ca. 120 g*, mit einer **Ersatzrolle** aus dem Lager samt Lagerort (gleiche Sorte, sonst gleiches Material in sehr ähnlicher Farbe). Dieselbe Ersatzrolle nennt auch die Warnung beim Druckstart. Als Reserve rechnet die App 3 % plus 5 g zum Bedarf (fürs Spülen und weil das Restgewicht nur geschätzt ist). Das ist ein Hinweis, der Druck startet trotzdem. Ist das Restgewicht einer Rolle unbekannt, steht dort „Rest unbekannt“. Das sagen auch das Fenster *An … senden* und die Meldung beim Druckstart.
- Wird ein Drucker frei und ein geplanter Druck passt, kommt eine Meldung („Nächster Druck passt · P1S Keller“).
- Ist ein geplanter Druck gut fertig, zählt die App die Anzahl herunter oder hakt ihn ab (mit Meldung). *✓ Gedruckt* zählt ein Stück herunter. Beim letzten Stück hakt es den Eintrag ab. In der Stückliste des Projekts bleibt die Gesamtzahl stehen, die gedruckte Zahl steigt. Die Meldung danach bietet *Rückgängig* an.
- **Material:** je Eintrag die Kleinteile, die der Druck braucht (Magnete, Schrauben, Einschmelzmuttern …), Menge je Druck; die App rechnet mit der Anzahl. Kommt der Eintrag aus der Bibliothek, gilt automatisch das benötigte Material des Modells; eigene Teile kommen dazu. Fehlt ein Teil im Lager, gleich „＋ Neues Kleinteil anlegen“. *Verbrauch abbuchen* zieht es vom Bestand ab, für alle Drucke des Eintrags samt den abgehakten; die Zahl kannst du ändern. Nach einer Buchung bleibt das Feld leer, damit nichts doppelt zählt. Hakst du den letzten Druck ab, ohne abgebucht zu haben, öffnet sich das Fenster von selbst.
- **Druckwünsche:** Ein angenommener Wunsch steht in der Warteschlange, mit „Link öffnen“ (z. B. zur MakerWorld-Seite). Über „Druckdatei verknüpfen“ lädst du die geslicte Datei hoch oder wählst eine vorhandene. Ist der Druck fertig oder abgehakt, gilt der Wunsch automatisch als gedruckt, und der Gast sieht das.
- **Priorität und Reihenfolge:** Jeder Eintrag hat eine Priorität: *normal*, *hoch* oder *eilig*. Die Liste sortiert erst nach Priorität, dann nach Reihenfolge. Mit **↑** und **↓** schiebst du einen Eintrag eine Stelle nach oben oder unten, innerhalb seiner Priorität. Das geht auch mit der Tastatur: Tab zum Knopf, dann Enter oder Leertaste. Wechselt ein Eintrag die Priorität, steht er am Ende der neuen Gruppe. Die App merkt sich die Reihenfolge. Ausschalten kannst du die Funktion unter *Einstellungen › Funktionen › Priorität und Reihenfolge in der Warteschlange*. Dann zeigt die Liste die Einträge wieder in der Reihenfolge, in der du sie angelegt hast.
- Oben steht, **was für alles Geplante fehlt**: Filament (Gramm gegen den Bestand) und Kleinteile (Stück gegen den Bestand), mit *Fehlende Kleinteile auf den Einkaufszettel*. Je Eintrag zeigt ✓/✗, ob das Material da ist.

<!--{/div}-->

<!--{div}-->

<!--{div .tip .warn style="margin-top:0" tight}-->
**Erst Merkliste, Senden auf Wunsch:** Die Warteschlange sagt, *was als Nächstes* und *auf welchem Drucker*. Bei **Klipper, OctoPrint und PrusaLink** lädt *An … senden* die geslicte Datei auf den Drucker und startet sie auf Wunsch (Funktion „Datei direkt an Klipper, OctoPrint, PrusaLink senden“, ab Werk aus und auf eigene Gefahr; du schaltest sie unter *Einstellungen › Funktionen* ein; vorher bestätigen, dass das Bett frei ist).

Bei **Bambu Lab** geht das nur mit den Funktionen „Live-Steuerung“ und „Datei an Bambu senden und starten“ (beide Standard aus, auf eigene Gefahr). Sonst liest die App nur mit, und du startest wie gewohnt am Drucker oder im Slicer. Ein Drucker nimmt einen Druck nur an, wenn er frei ist. Das Senden ist an keinem echten Drucker erprobt.
<!--{/div}-->

<!--{div .tip tight}-->
**Erkannt wird am Namen:** Heißt der Druck am Drucker wie der geplante Druck (Dateiname ohne Endung, z. B. „Werkzeughalter Set“), ordnet die App ihn zu. Zusätze wie „(2)“ oder „.gcode“, die Bambu Studio anhängt, stören nicht. Wurde die Datei doch umbenannt, zählt, dass sie kurz vorher über „Im Slicer öffnen“ geholt wurde und die Druckzeit passt.
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-archive.jpg" alt="Bildschirmfoto (PC): Druckarchiv: je Modell Anzahl, Erfolgsquote, Ø Kosten" style="max-height:46mm"><figcaption><span class="chip">PC</span>Druckarchiv: je Modell Anzahl, Erfolgsquote, Ø Kosten</figcaption></figure>

<!--{div}-->

<!--{style="margin-top:0"}-->
### Druckarchiv

- Gedruckte Dateien landen beim Erfassen im Archiv, bis zur eingestellten Größe (ab Werk 2000 MB). Ist der Speicher fast voll, archiviert die App nicht. Von Klipper, OctoPrint und PrusaLink bleibt eine verschlankte Kopie, die sich nicht drucken lässt, außer der Druck kam aus der Warteschlange.
- Je Modell: wie oft gedruckt, Erfolgsquote, Ø Gramm, Kosten, Zeit.
- *In den Druckordner* legt die Datei in den Ordner **Drucke**, *Herunterladen* speichert sie direkt auf deinem Gerät, *In die Warteschlange* plant sie ein.

<!--{/div}-->

<!--{/div}-->

### Warteschlange: Stückliste, Termine, Rollentausch, Ruhezeiten, Sonnenstrom

- **Stückliste je Projekt:** geplante Dateien mit Anzahl, etwa „7 von 14 Teilen fertig“. Gezählt werden Abgehaktes und gelungene Drucke im Projekt mit passendem Namen.
- **Liefertermin je Projekt:** Die App erinnert ab 2 Tagen vor dem Termin und danach, solange etwas offen ist. Sie erinnert früher, wenn die restliche Druckzeit mehr als 60 % der Zeit bis zum Termin braucht.
- **Rollentausch vor dem Druck:** Fehlt eine Farbe im AMS, schlägt die Warteschlange die passende Rolle aus dem Lager vor und nennt das Fach, das dafür frei werden kann. Verliehene Rollen schlägt sie nicht vor. Liegt keine passende Rolle im Lager, sagt sie nur das.
- **Ruhezeiten je Drucker** (*Einstellungen › Drucker &amp; AMS*; mit anderen Druckern als Bambu: *Drucker &amp; Mehrfarb-Einheiten*): Zeiten, in denen nicht gedruckt werden soll. Der Zeitplan meidet sie. Passt ein Druck in keine Lücke dazwischen, plant die App ihn direkt nach der nächsten Ruhezeit und schreibt „läuft in die Ruhezeit“ dazu. Beim Druckstart in der Ruhezeit kommt ein Hinweis.
- **Drucken mit Sonnenstrom:** Der Zeitplan zeigt, wie viel eines langen Drucks in die Sonnenstunden fällt, und schlägt einen besseren Start vor.

### Vorschlag, Zeitleiste, Druckplatte, Nachdruck

- **Nächster Druck** (Funktion „Nächsten Druck vorschlagen“, ab Werk aus): Ist ein Drucker fertig, nennen Druckerseite, Warteschlange und Startübersicht den passenden Eintrag mit Grund. Du startest ihn selbst und bestätigst, dass das Druckbett leer ist. *Anderen vorschlagen* zeigt den nächsten, *Heute nicht mehr* blendet den Vorschlag bis morgen aus. Nach einem Fehldruck erfasst und bewertest du erst den Druck.
- **Zeitleiste je Drucker** (ab Werk aus): Je Drucker eine Zeile mit dem laufenden Druck und den geplanten Einträgen. ◆ markiert den Termin, Einträge ohne Druckzeit stehen unter *Nicht eingeplant*. Ein Tipp springt zur Karte. Die Zeitleiste startet nichts, und auf defekten oder stummen Druckern plant der Zeitplan nicht mehr. ⚠ Nicht mit echten Druckern geprüft.
- **Frage nach der Druckplatte:** Nennt die geslicte Datei einen Plattentyp, fragt die App vor *An … senden*, ob diese Platte drauf liegt. Du kannst die Frage unter *Funktionen* abschalten. Das Fenster zeigt auch fällige Wartung.
- **Fehlende Teile nachdrucken** (ab Werk aus): War ein Druck teilweise gut oder ein Fehldruck, fragt die App nach dem Bewerten, ob du nachdrucken willst. Die Datei druckt die ganze Platte; brauchst du nur die fehlenden Teile, slicst du sie neu. Die App startet nichts. Mit *Nicht nachdrucken* zeigt ein Druckwunsch nur die Teile als gedruckt, die es gibt (zum Beispiel 7 von 10), abschließen kannst du ihn trotzdem. Ist gar kein Teil gedruckt, bleibt der Wunsch angenommen: Plane ihn neu ein oder lehne ihn ab. Löschst du den Fehldruck oder bewertest ihn auf gut, zählen die Teile wieder. Nimmst du einen Nachdruck aus der Warteschlange, fragt die App noch einmal: bei einem Druckwunsch immer, sonst nur, wenn der Druck höchstens 14 Tage alt ist. Löschst du den Fehldruck oder bewertest du ihn auf gut, verschwindet auch ein Nachdruck, der noch nicht begonnen hat.
- **Für den Vorrat:** Mit *Fertige Teile* (Kapitel 6) ordnest du einen Druck beim Erfassen einem Produkt zu.

### Datei an Bambu senden und starten

<!--{div .tip .warn tight}-->
**⚠ Auf eigene Gefahr, an keinem echten Drucker erprobt:** Bambu dokumentiert das Starten über das Heimnetz **nicht offiziell**. Ein Firmware-Update kann es jederzeit ändern. Nutze es nur bei freiem Druckbett und bleib in der Nähe, bis die erste Schicht liegt. Die Nutzung erfolgt auf eigene Gefahr; die Software wird ohne Gewähr bereitgestellt. Einzelheiten zur Haftung stehen in der Lizenz und im Haftungshinweis.
<!--{/div}-->

- Funktion „Datei an Bambu senden und starten“ einschalten (Standard aus). Sie geht **nur zusammen mit der Live-Steuerung**.
- In der Warteschlange **An … senden**: Die App lädt die geslicte `.gcode.3mf` per FTPS (verschlüsselte Dateiübertragung) auf die SD-Karte des Druckers und startet sie mit der Platte aus der Datei.
- Die Filamente ordnet die App den AMS-Fächern nach Material und Farbe zu. Fehlt eins, wird **nicht** gestartet.
- Wählbar: *Hochladen und gleich drucken* oder *Nur hochladen*, *Bett vorher vermessen*, *Zeitraffer am Drucker aufnehmen*. Zum Starten bestätigst du „Das Druckbett ist leer und vorbereitet“ und „Verstanden: Starten auf eigene Gefahr“.
- Drucker mit zwei Düsen (z. B. H2D): nur hochladen, gestartet wird am Drucker.

<!--{/section}-->

<!--{section .kap #k11}-->

<!--{div .keep}-->

## 11. Einkauf, Shop-Suche und Bestellvorschlag

<!--{.lead}-->
Einkaufszettel und Wunschzettel mit Preisvergleich: Die App holt die Preise aus den Shops, prüft sie im Hintergrund und sucht auf Wunsch weitere Shops für genau dasselbe Produkt.

<div class="tabs"><span><i>●</i>Einkaufsliste</span><span><i>●</i>Unterwegs</span><span><i>●</i>Ware einbuchen</span><span><i>●</i>Bestellmail</span></div>

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-purchases.jpg" alt="Bildschirmfoto (PC): Einkaufszettel, sortiert nach Wichtigkeit"><figcaption><span class="chip">PC</span>Einkaufszettel, sortiert nach Wichtigkeit</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-purchases.jpg" alt="Bildschirmfoto (Handy): Einkaufszettel"><figcaption><span class="chip m">Handy</span>Einkaufszettel</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Die Zettel

- **Einkauf**: was bald gekauft wird. **Wunsch**: „irgendwann, wenn der Preis stimmt“, mit Wunschpreis.
- Jeder Eintrag hat eine **Wichtigkeit** von ★★★★★ *Sofort* bis ★ *Irgendwann*; das Wichtigste steht oben. Du wählst sie direkt neben dem Namen.
- **Preis-Ampel** gegenüber dem zuletzt bezahlten Preis; bei Filament steht dabei, wie viel davon noch im Lager liegt. Bei einem Set vergleicht die App den Preis je Rolle.
- Unten die **Summe je Shop inkl. Versand** und „noch … bis versandfrei“.

<!--{/div}-->

<!--{div}-->

### Knöpfe je Eintrag

- ↗ zum (günstigsten) Shop · ↻ Preis jetzt prüfen · **Shops suchen** (Abschnitt „Shop-Suche“) · ☆ später, auf den Wunschzettel · ✎ Ändern · ✓ erledigt (gekauft) · löschen.
- **+ Projekt** (Fenster „Neues Einkaufsprojekt“): Ordner für mehrere Teile, z. B. „Wiege-Station“. Ins Feld *Teile mit Links einfügen* kommt eine Zeile pro Teil: Name und Link oder nur der Link. Die App holt danach die Preise. Summe und Wichtigkeit gelten fürs ganze Projekt. Den Ordner klappst du auf und zu und schiebst alle Teile mit einem Tipp auf den Einkaufs- oder Wunschzettel. Beim Bearbeiten ordnest du ein Teil einem Projekt zu. Löschst du das Projekt, bleiben die Teile lose auf dem Zettel, außer du hakst „Beim Löschen auch alle Teile im Projekt löschen“ an.
- **Shop entfernen:** Bei *✎ Ändern* stehen unten *Weitere Shops*, ein ✕ entfernt einen davon.
- **Alles zum Einbuchen übernehmen**: Beim Buchen streicht Layerholm genau den Eintrag, aus dem die Position stammt, auch wenn du dort Hersteller oder Farbe änderst. Buchst du weniger, bleibt der Rest auf dem Zettel.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k11b}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Etwas Neues auf den Zettel setzen

<p style="max-width:170mm"><span class="ui">Einkauf › + Filament</span> (oder <i>+ Zubehör / Sonstiges</i>). Bei Filament Hersteller, Material und Farbe eintragen, dazu die Anzahl. Das Wichtigste ist der <b>Link</b>:</p>

<!--{div .pair style="grid-template-columns:1fr 60mm"}-->

<figure class="desk"><img src="../booklets/images/desk-purchase-new.jpg" alt="Bildschirmfoto (PC): Neu: Filament mit Herstellerlink und Wunschpreis" style="max-height:120mm"><figcaption><span class="chip">PC</span>Neu: Filament mit Herstellerlink und Wunschpreis</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-purchase-new.jpg" alt="Bildschirmfoto (Handy): Neues Filament auf dem Einkaufszettel" style="max-height:120mm"><figcaption><span class="chip m">Handy</span>derselbe Dialog</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Nimm den Herstellerlink**: die Produktseite beim Hersteller selbst (z. B. polymaker.com, bambulab.com, sunlu.com), nicht irgendeinen Shop. Auf der Herstellerseite steht fast immer die **EAN** (die Strichcode-Nummer des Produkts). Über die EAN erkennt die Shop-Suche dasselbe Produkt in anderen Shops sicher (*✓ gleiche EAN*). Andere Treffer prüfst du selbst.
<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Die Felder

- **Link zum Shop**: Herstellerlink oder ein Shop. Der Preis wird automatisch geholt (nicht bei Amazon).
- **Link 2**: optional ein zweiter Shop; angezeigt wird der günstigere.
- **Rollen im Set**: Verkauft der Shop ein Set, trägst du die Zahl der Rollen ein (1 = einzelne Rolle). Layerholm rechnet die nötigen Packungen für deine Menge aus und zeigt Preis je Rolle und Preis je Kilo. Das Kilo ergibt sich aus dem Gewicht deiner früheren Rollen dieser Sorte. Bei Shops aus der Shop-Suche liest die App die Zahl aus dem Titel („4 x 1 kg“, „3 Rollen“). Du kannst sie im Dialog beim jeweiligen Shop ändern. Tauschst du einen Link, verwirft die App Preis, Titel, Verfügbarkeit und Verlauf des alten Shops.
- **Dein Preis**: leer lassen = Shop-Preis.
- **Wunschpreis**: erreicht oder unterschreitet der günstigste Shop-Preis ihn, kommt eine Meldung. Hast du „Dein Preis“ ausgefüllt, zählt nur der.

<!--{/div}-->

<!--{div}-->

### Danach

- Alle Links werden im Hintergrund geprüft, auch wenn die App zu ist (Abstand unter <span class="ui">Einstellungen › Einkauf &amp; Bestellwesen › Preisprüfung</span>, ab Werk alle 6 Stunden).
- Angezeigt wird der günstigste lieferbare Shop **inkl. Versand**; wieder lieferbar und günstiger gibt es als Meldung.
- **Lieber kein Preis als ein falscher:** Passt ein Preis nicht sicher zu deinem Artikel, übernimmt die App ihn nicht und nennt den Grund. Das gilt für gelöschte Varianten, fremde Währungen, Preisspannen, mehrdeutige Zahlen wie „1.234“, Preise von „Ähnliche Produkte“ und Links, die auf die Startseite oder eine Suche umleiten.
- Schlägt die letzte Prüfung fehl, steht am alten Preis „⚠ letzte Prüfung fehlgeschlagen“.
- Hat ein Posten noch keinen Preis, steht bei der Summe „noch unbekannt“. Darunter liest du, was er nach deinem letzten Kauf etwa kosten würde.
- „günstigster Kauf“ ist der niedrigste Preis, den du je bezahlt hast, kein heutiges Angebot.
- **Preis per KI:** Nennt ein Shop seinen Preis nicht maschinenlesbar, holt der Server die Seite und lässt die eingestellte KI (Kapitel 22) den Preis aus dem Text unter der Produktüberschrift lesen. Das passiert nur bei der Prüfung im Hintergrund oder eines einzelnen Eintrags, nicht in der Shop-Suche. Die App übernimmt den Preis nur, wenn er genau so auf der Seite steht, und markiert ihn mit „(KI)“. Abschalten: <span class="ui">Einstellungen › Einkauf &amp; Bestellwesen › Preisprüfung</span>. Mit Ollama bleibt der Text bei dir, bei Claude oder einem OpenAI-kompatiblen Dienst geht er an den Anbieter.
- Bei Amazon prüft die App keine Preise, dort steht „nur Link“. Shops mit Bot-Schutz oder ohne erkennbare Produktüberschrift stehen mit „kein Preis“ da.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k11c}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Shop-Suche: weitere Shops finden

<!--{style="max-width:170mm"}-->
Tippe beim Eintrag auf die **Lupe**. Oben steht der Link aus dem Eintrag (oder du fügst den Herstellerlink hier ein), dann *Suchen*. Die App sucht im Internet nach Shops, die das Produkt führen, holt Preis und Versand und zeigt, wie sicher es dasselbe Produkt ist. Das dauert etwa 10–30 Sekunden.

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### So liest du das Ergebnis

<table class="t">
        <tr><td style="width:30mm"><b class="ok">✓ gleiche EAN</b></td><td>Der Shop nennt dieselbe EAN, es ist sicher dasselbe Produkt.</td></tr>
        <tr><td><b class="ok">✓ passt</b></td><td>Über die EAN gefunden oder Name, Farbe und Gewicht passen.</td></tr>
        <tr><td><b class="wa">? prüfen</b></td><td>Etwas weicht ab, z. B. „3 kg“ statt 1 kg. Sieh es dir erst an.</td></tr>
        <tr><td><b>nur Link</b></td><td>Amazon: Link wird gespeichert, Preis nicht automatisch geprüft.</td></tr>
      </table>

<!--{/div}-->

<!--{div}-->

### Preise und Übernehmen

- Rechts der Stückpreis, darunter der Versand („versandfrei“, „+ 4,90 €“; mit ~ = geschätzt) und **„ges.“** = Gesamtpreis für die eingetragene Anzahl inkl. Versand.
- Vorausgewählt ist, was sicher passt und einen Preis hat. Hake an und tippe auf *Ausgewählte übernehmen*. Die App prüft die Shops ab jetzt mit, der günstigste steht im Zettel.
- Ohne Link sucht die App nach Hersteller, Material und Farbe. Das findet mehr, aber ungenauer.
- **Preis pro kg:** Nennt der Shop das Gewicht („3 kg“, „1000 g“), steht der kg-Preis dabei; bei verschiedenen Größen ist der günstigste pro kg markiert, daran siehst du, ob sich eine Großrolle lohnt.

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Versandkosten:** Meist erkennt die App nur „versandfrei ab …“. Fehlende Beträge trägst du einmal unter <span class="ui">Einkauf › Versandkosten</span> je Shop ein; die App überschreibt sie nicht mehr. Bis dahin rechnet die App mit dem Schätzwert aus den Einstellungen und markiert ihn mit ~. Den Knopf siehst du, sobald ein Eintrag einen Shop-Link hat.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k11d}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Bestellvorschlag

<!--{/div}-->

Tippe unter *Einkauf* auf *Bestellvorschlag*. Was fehlt: Sorten unter Mindestbestand oder mit Reichweite von höchstens 21 Tagen (Vorgabe, einstellbar). Die Reichweite rechnet die App aus dem Verbrauch der letzten 60 Tage, wie auf der Rollenkarte und unter *Ausgaben & Verbrauch*. Beim Mindestbestand zieht die App ab, was im Lager, unter *Unterwegs* oder auf dem Zettel steht. Wegen kurzer Reichweite schlägt sie eine Sorte nur vor, wenn keine ungeöffnete Rolle da ist und nichts unterwegs oder auf dem Zettel steht. Die Reichweite schätzt die App erst, wenn sie mindestens 14 Tage Verbrauch kennt. Gruppiert nach dem Shop mit dem besten letzten Preis; je Sorte stehen die bisherigen Shops mit Preis und Datum. Anhaken, Menge wählen, *Auf den Einkaufszettel*.

Die 21 Tage sind der Vorlauf aus *Einstellungen › Einkauf &amp; Bestellwesen*. Du kannst ihn je Sorte und je Händler ersetzen. Trage an der Sorte im Steckbrief die **Lieferzeit** in Tagen ein. Für einen Händler schreibst du unter *Einstellungen › Einkauf & Bestellwesen* eine Zeile wie „Bambu Lab Shop: 5“. Es gilt zuerst die Sorte, dann der Händler mit dem besten letzten Preis, zuletzt der Vorlauf.

<!--{/section}-->

<!--{section .kap #k12}-->

<!--{div .keep}-->

## 12. Unterwegs und Ware einbuchen

<!--{.lead}-->
Bestellt ist nicht geliefert: Bestellte Ware steht unter **Unterwegs**. Erst wenn sie da ist, buchst du sie unter **Ware einbuchen**. Dann stimmen Bestand und Garantiedatum.

<!--{div .pair .short}-->

<figure class="desk"><img src="../booklets/images/desk-incoming.jpg" alt="Bildschirmfoto (PC): Unterwegs: bestellt, noch nicht da"><figcaption><span class="chip">PC</span>Unterwegs: bestellt, noch nicht da</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-incoming.jpg" alt="Bildschirmfoto (Handy): Teile einzeln abhaken"><figcaption><span class="chip m">Handy</span>Teile einzeln abhaken</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Unterwegs

- Ware kommt nach *Unterwegs* aus der Bestellmail („Noch unterwegs“), aus *Ware einbuchen* oder aus „Zuletzt eingebucht“ (auch nur einzelne Teile oder ein Teil der Stückzahl). Buchst du weniger, als bestellt ist, bleibt der Rest unter *Unterwegs*; *Rest kommt nicht mehr* legt ihn in den Papierkorb. Hat ein anderes Gerät die Lieferung schon gebucht, bucht die App sie nicht noch einmal. Die Knöpfe dafür: *Noch unterwegs* in der Bestellmail, *Unterwegs* unter *Ware einbuchen* und der Lastwagen bei *Zuletzt eingebucht*. Was schon benutzt ist, bleibt gebucht: angebrochene, verbrauchte, bedruckte, verliehene und verbaute Teile und Rollen im AMS. Die Garantie läuft ab Ankunft.
- Vom Versand bekommt jede Teillieferung ihren Anteil, der Rest bleibt bei der Bestellung. Kostet eine Lieferung extra Versand, trag ihn beim Buchen unter *Zusätzlicher Versand für diese Lieferung* ein.
- Ist etwas angekommen, hakst du es ab, bei mehreren Stück mit Zähler (z. B. 1 von 3). Der Rest wartet weiter. Schneller beim Auspacken: **Auspacken: Karton scannen**. Der Strichcode hakt die passende Rolle ab. Klappt das Foto nicht, tippst du die Nummer ins Feld darunter ein oder nutzt einen Handscanner.
- **Ist da: Ware einbuchen** holt das Abgehakte nach *Ware einbuchen*, ohne Haken alles. Hast du etwas abgehakt, heißt der Knopf „n von m Stück angekommen: buchen“ und der Rest wartet weiter.
- **Erwartet am**: Liefertermin und Notiz (mit der Sendungsverfolgung, ab Werk aus, auch die Sendungsnummer); überfällige Lieferungen sind markiert.

<!--{/div}-->

<!--{div}-->

### Ware einbuchen

- Shop, Datum, Bestellnummer, Positionen mit Menge, Preis und Lagerort; bei neuen Rollen schlägt die App einen Platz vor (Lagerort-Regeln, Kapitel 4). Der Vorschlag zählt Rollen mit, die andere Positionen derselben Buchung schon belegen, und nimmt keinen vollen Platz. Mit den Lagerort-Regeln übernimmt eine neue oder duplizierte Filament-Position den Lagerort der vorigen nicht.
  - Passt die Menge nicht in den Platz, steht unter dem Lagerort eine Warnung („… ist voll“ oder „nur noch Platz für n“). **Auf freie Plätze verteilen** teilt die Position auf mehrere Plätze auf; der Preis „für alle“ wird auf den Cent aufgeteilt. Ein Rest ohne Platz bleibt ohne Lagerort. Für eine Position mit Haken „Probe“ schlägt die App ein Probenfach vor, wenn du eines angelegt hast.
  - Geprüft wird: Menge ganze Stück ab 1, Gewicht über 0, Preis nicht negativ, Datum höchstens morgen. Ein Doppelklick auf *Buchen* bucht nur einmal. Hast du dieselbe Rechnungsnummer beim selben Händler schon gebucht, fragt die App vorher nach.
- **Fremdwährung:** Steht ein Beleg (auch ein Kaufbeleg, Kapitel 17) oder eine Bestellmail in Dollar, Franken, Pfund, Złoty oder Kronen, trägt die App keinen Preis in ein Euro-Feld ein. Sie nennt den Betrag, du rechnest ihn um. Unter *Unterwegs* steht bei so einer Bestellung ein Hinweis, solange Preise fehlen. Buchst du sie ohne Preis, fragt die App vorher.
- **Aus Bestellmail übernehmen** (*Einkauf › Bestellmail*): Mail als .eml/.msg/.txt wählen oder Text einfügen. Bekannte Shops (Bambu Lab, Sunlu, Amazon, Polymaker, Filament Unger, HOZO, Shelly, Shopify-Shops wie Biqu) und PayPal-Belege erkennt die App sofort, ohne KI. Versandmails und Zahlungsbelege bucht sie nicht, sie ordnet sie nur der passenden Bestellung zu. Schon gebuchte Bestellnummern erkennt sie.
- **Vom Handy:** Android: in der Mail-App *Teilen › Layerholm* (App vorher installieren). iPhone: die Mail an den Telegram-Bot teilen; er erkennt Bestellbestätigungen.
- Gelb markiert = bitte prüfen. Gebucht wird erst mit *Buchen*; Korrekturen an Hersteller, Sorte, Farbe, Kategorie und Shop merkt sich die App für die nächste Mail.
- **Farbcode:** Gibt es die Sorte schon im Lager, übernimmt die neue Rolle deren Farbcode. Sonst kommt er aus der Farbtabelle des Herstellers (eingebaut sind Filament Unger (PLA+, PETG, ABS+) und SUNLU PETG), oder aus der freien Filament-Datenbank mit rund 85 Herstellern (eSun, ELEGOO, Prusament, Creality, Polymaker, Bambu Lab …); das Farbfeld schlägt dann auch die Farbnamen vor.
- Neue Rollen gelten als **eingeschweißt** (Haken je Position). Packst du eine aus, tippe auf der Rollenkarte auf *Ausgepackt*; ab dann zählt die Zeit fürs Trocknen. Rollen, die schon im Lager sind: alle auf einmal über den Hinweis **„… neue Rollen: noch eingeschweißt?“** oben im Lager (angehakt = eingeschweißt, ohne Haken = schon ausgepackt), einzeln über die Rollenkarte (auf die Rolle tippen, nicht auf den Stift) › *Ist eingeschweißt*.
- **Andere Shops** liest eine **KI (optional)**: eigener KI-Server, Claude oder ein OpenAI-kompatibler Dienst (Kapitel 22). Ohne KI trägst du diese Bestellungen von Hand ein; alles andere funktioniert genauso.

<!--{/div}-->

<!--{/div}-->

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-inbox.jpg" alt="Bildschirmfoto (PC): Ware einbuchen (am PC am bequemsten)" style="max-height:115mm"><figcaption><span class="chip">PC</span>Ware einbuchen (am PC am bequemsten)</figcaption></figure>

<!--{/div}-->

### Sendungsverfolgung für Unterwegs

Funktion „Sendungsverfolgung für Unterwegs“ (ab Werk aus): *Einkauf › Unterwegs › Erwartet am / Sendung*, Sendungsnummer eintragen. Die App erkennt den Paketdienst (DHL/Deutsche Post, DPD, Hermes, GLS, UPS, FedEx, Amazon, sonst ein Sammeldienst); ein Tipp öffnet seine Seite. Eine Nummer mit 12 Ziffern kann zu DHL oder FedEx gehören: Steht DHL oder FedEx im Shopnamen, nimmt die App diesen Dienst, sonst den Sammeldienst; du kannst den Paketdienst auch selbst wählen. Die App fragt selbst nichts ab.

<!--{/section}-->

<!--{section .kap #k13}-->

<!--{div .keep}-->

## 13. Modell-Bibliothek

<!--{.lead}-->
Reiter *Modelle* (Funktion „Modell-Bibliothek“ erst einschalten): deine eigenen 3D-Dateien mit Vorschau, 3D-Ansicht, Ordnern und Schlagworten, daneben die Reiter *Druckwünsche*, *Gäste* (nur Admins) und *Druckarchiv*.

<!--{/div}-->

- Eigene **STL, 3MF, OBJ** (mit Vorschau und 3D-Ansicht) sowie **STEP, SCAD, F3D** (nur aufbewahren). Dateien hineinziehen oder wählen, gleich Schlagworte vergeben. Leere Dateien, abgeschnittene 3MF-Dateien und abgeschnittene binäre STL-Dateien nimmt die Bibliothek nicht an.
- **Ordner „Bibliothek“ im Druckordner:** dort gespeicherte Dateien holt die App in der Regel innerhalb einer Minute; Unterordner werden zu Ordnern in der Bibliothek. Unter Windows geht es auch direkt im gewählten Bibliotheksordner (lose Dateien und Unterordner mit Namen; die Nummern-Ordner verwaltet die App). Ideal für Downloads von MakerWorld: Profil für den eigenen Drucker wählen, 3MF dort hinein speichern. Titel, Ersteller, Lizenz und Profil übernimmt die App aus der Datei (ein direkter Download aus der App ist bei MakerWorld nicht möglich).
- **Ordner und „Neu“:** Ordner bis zu 15 Ebenen tief (z. B. *Werkstatt › Projekt X › Teile*), oben die Pfadleiste, Unterordner als Kacheln; *＋ Ordner* legt einen Ordner an; steckst du schon in einem, heißt der Knopf *＋ Unterordner*. Im Modell-Dialog den Ordner wählen (auch „Neuer Ordner …“ mit `/` für Unterordner). Neue Modelle tragen **NEU**, der Filter *Neu* zeigt sie zum Verschlagworten und Einsortieren; nach *Speichern* sind sie eingeordnet. Sortieren nach Datum, Name oder Größe.
- **Mehrere auf einmal:** *Auswählen*, Modelle antippen, dann *Verschieben*, *Schlagwort*, *Gesehen* oder *Löschen*.
- **Vorhandene Sammlung:** unter *Einstellungen › Modell-Bibliothek* einen Ordner (auch auf dem NAS) **verknüpfen** (Dateien bleiben dort, ein Kettenzeichen markiert sie) oder **übernehmen** (kopieren). Dort lässt sich auch der Ablageort ändern (Heft „Installation und Einrichtung“, Kapitel 20).
- **Platz:** Eine Datei darf höchstens 1 GB groß sein. Plan für die Bibliothek 20 bis 50 GB freien Speicher ein.
- Vorschaubild: aus der 3MF (Bambu Studio/Orca/Prusa) oder einmal im Browser gerendert. Die 3D-Ansicht drehst du durch Ziehen, zoomst mit Rad oder zwei Fingern; „Als Vorschaubild“ speichert die aktuelle Ansicht. Ist eine Datei entpackt größer als 200 MB, gibt es keine 3D-Ansicht; öffne sie im Slicer.
- Die Bibliothek zeigt zuerst 100 Modelle, *Weitere Modelle laden* holt die nächsten. Suche und Filter finden auch Modelle, die noch nicht zu sehen sind.
- Je Modell: Maße in mm, Dreiecke, Quelle (z. B. MakerWorld-Link) und Notiz. Aus dem Druckarchiv kommen dazu, wie oft es gedruckt wurde und was es im Schnitt kostete.
- **In den Druckordner** legt die Datei in den Ordner „Drucke“, von dort im Slicer öffnen. Liegt dort schon eine andere Datei mit diesem Namen, bekommt die neue eine Zahl (auch im Druckarchiv). Geslicte Dateien (.gcode.3mf) gehen mit **In die Warteschlange** direkt dorthin (Reiter *Drucker › Warteschlange*).
- Die Dateien brauchen Platz im Container (Heft „Installation und Einrichtung“, Kapitel 1 und 19). Sie sind nicht in der nächtlichen Sicherung, wohl aber in der Komplettsicherung, im Umzugspaket und in der Proxmox-Sicherung.

<!--{/section}-->

<!--{section .kap #k14}-->

<!--{div .keep}-->

## 14. Druckwünsche von Freunden

<!--{.lead}-->
Bei „Für Freunde und Bekannte“ und „Ich verkaufe“: Freunde, Familie oder Vereinskollegen schicken dir Wünsche, mit eigenem Konto im Gast-Zugang, mit Link oder Datei. Ihr schreibt euch je Wunsch Nachrichten, und der Gast sieht, wie weit sein Wunsch ist.

<!--{/div}-->

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-wishes.jpg" alt="Bildschirmfoto (PC): Mehr › Druckwünsche: die Wünsche mit Verlauf"><figcaption><span class="chip">PC</span>Mehr › Druckwünsche: die Wünsche mit Verlauf</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-wishes.jpg" alt="Bildschirmfoto (Handy): Druckwünsche"><figcaption><span class="chip m">Handy</span>Druckwünsche</figcaption></figure>

<!--{/div}-->

<h3>1. Freund einladen</h3>

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Voraussetzung ist der **Gast-Zugang** (Einstellungen › Funktionen, Anleitung `OPERATION.md`). Ohne ihn steht nirgends „Gast einladen“; die Seite <span class="ui">Mehr › Gäste</span> erklärt dann, wie du ihn einschaltest.
   - Linux und Proxmox: `GATEWAY_ENABLED=1` in `gateway.env` (Ordner `/var/lib/layerholm-gateway`) und `systemctl enable --now layerholm-gateway`, bei einer neuen Installation `WITH_GATEWAY=1 bash install.sh`.
   - Windows: das Setup noch einmal starten und die Aufgabe „Gast-Zugang einrichten“ wählen.
   - Docker: `GATEWAY_ENABLED: "1"` in der `docker-compose.yml`, Port 3100 freigeben, Container neu starten.
   - Home Assistant: bei Layerholm unter den Apps (früher Add-ons) die Option `guest_gateway` (vorher `gast_pforte`) einschalten, Port 3100 freigeben, Add-on neu starten.
   - Sind schon Gäste gespeichert, listet die Seite sie auch ohne Gast-Zugang: Du kannst die Auskunft herunterladen und löschen. Unter Linux verbindet sich die App danach innerhalb weniger Sekunden mit dem Gast-Zugang. Du kannst den Gast-Zugang auch nur im Heimnetz betreiben. Unter Docker und im Add-on geht das nicht.
1. <span class="ui">Mehr › Gäste</span>: Beim ersten Mal trägst du die **Adresse des Gast-Zugangs für Gäste** ein (z. B. `https://gast.example.de`, Protokoll, Rechner und, falls nötig, Port, ohne Pfad). Danach Namen eintragen, Gültigkeit des Links und Kontodauer wählen, einladen.
1. Den Link gleich kopieren und z. B. per Messenger schicken. Er wird **nur direkt nach dem Anlegen** angezeigt. Er gilt **einmal** und **7 Tage** (wählbar: 1, 3, 7, 14 oder 30). Solange der Gast ihn nicht benutzt hat, kannst du einen neuen Link schicken oder den Gast löschen. Der Einladungstext für WhatsApp, Mail und Teilen nennt zusätzlich die feste Anmeldeadresse: „Später meldest du dich hier an: https://…/guest (Lesezeichen setzen).“ Der Gast braucht sie, weil der Einladungslink nur einmal funktioniert.
1. **Link verloren oder abgelaufen?** Steht der Gast noch auf „Eingeladen“, hat sich also noch nicht angemeldet, zeigt seine Zeile **Neuen Link schicken**. Layerholm fragt vorher nach. Mit „Ja, neuen Link“ erzeugt es einen frischen Link, 7 Tage gültig und einmal nutzbar. Der bisherige Link geht sofort nicht mehr. Den neuen siehst du nur jetzt, mit denselben Knöpfen zum Kopieren, Teilen, für WhatsApp und Mail. Für einen Gast, der sich schon angemeldet hat, gibt es den Knopf nicht, denn sein Konto besteht. Pro Gast gehen drei neue Links in der Stunde, für alle Gäste zusammen zwanzig. Jeder neue Link steht im Protokoll.
1. **Passwort oder Authenticator verloren?** Schalte unter <span class="ui">Einstellungen › Funktionen</span> „Gast-Zugang: Anmeldung zurücksetzen“ ein. Dann zeigt jeder Gast mit Konto den Knopf **Zugang zurücksetzen**. Layerholm fragt vorher nach und erzeugt einen Link, der 24 Stunden und einmal gilt. Du siehst ihn nur jetzt und gibst ihn selbst weiter, der Gast-Zugang verschickt nichts. Bis der Gast den Link benutzt, gilt sein alter Zugang. Dann legt er ein neues Passwort fest und richtet bei Bedarf den Authenticator neu ein. Altes Passwort, alter Authenticator und alte Ersatzcodes gelten danach nicht mehr, und er ist überall abgemeldet. Wünsche, Nachrichten und Dateien bleiben. Ein neuer Link macht den alten ungültig, mit **Reset-Link zurückziehen** nimmst du ihn zurück. Sperren oder Löschen des Gasts und der Notfall-Knopf beenden offene Links. Im Protokoll steht, wer den Link wann erzeugt und wann der Gast ihn eingelöst hat, ohne den Link selbst. Auf der Anmeldeseite des Gast-Zugangs steht der Hinweis, bei der Werkstatt nach einem Link zu fragen. Meldet die App, der Gast-Zugang sei zu alt, aktualisiere den Gast-Zugang.
1. **Gast sperren:** <span class="ui">Mehr › Gäste</span> › **Sperren**. Antwortet der Gast-Zugang gerade nicht, merkt Layerholm die Sperre vor und holt sie nach, sobald der Gast-Zugang erreichbar ist. Bis dahin kann sich der Gast dort noch anmelden.
1. Dein Freund öffnet den Link, liest den kurzen Datenschutzhinweis und legt im Gast-Zugang ein **Konto mit eigenem Passwort** an. Danach ist er angemeldet.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-guests.jpg" alt="Bildschirmfoto (PC): Mehr › Gäste: Zugang von außen" style="max-height:120mm"><figcaption><span class="chip">PC</span>Mehr › Gäste: Zugang von außen</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-guests.jpg" alt="Bildschirmfoto (Handy): Gäste" style="max-height:120mm"><figcaption><span class="chip m">Handy</span>Gäste</figcaption></figure>

<!--{/div}-->

<!--{.small}-->
Die Anmeldeseite bleibt unter *Anmeldeseite für Gäste* sichtbar, mit *Kopieren* und *Ändern*. Sie besteht aus der eingetragenen Adresse plus `/guest`. Läuft bei dir noch eine ältere Fassung des Gast-Zugangs, nennt die App die alte Adresse mit `/gast`. Beide funktionieren nach dem Update des Gast-Zugangs. Fehlt die Adresse, lässt die App den Satz im Einladungstext weg. Gäste speichern sie als Lesezeichen und kommen darüber später wieder, auch ohne neuen Link.

<!--{.small}-->
Einen Gast-Zugang direkt an der App gibt es nicht: Unter *Einstellungen › Konto &amp; Benutzer* legst du nur Admin, Werkstatt und Nur ansehen an.

<h3>2. Was der Gast sieht</h3>

<!--{div .pair .mobs style="grid-template-columns:55mm 55mm 1fr;align-items:start"}-->

<figure class="mob"><img src="../booklets/images/mob-guest.jpg" alt="Bildschirmfoto (Handy): Wünsche" style="max-height:100mm"><figcaption><span class="chip m">Handy</span>Wünsche</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-guest-new.jpg" alt="Bildschirmfoto (Handy): Neuer Wunsch" style="max-height:100mm"><figcaption><span class="chip m">Handy</span>Neuer Wunsch</figcaption></figure>

<!--{.small style="margin-top:6mm"}-->
Links ein Wunsch mit Rückfrage der Werkstatt, rechts der erste Schritt eines neuen Wunsches. Am PC sieht die Seite genauso aus, nur breiter.

<!--{/div}-->

<ul>
    <li>Im Gast-Zugang steht oben der <b>Name deiner Werkstatt</b> (<i>Einstellungen › Drucken für andere</i>), darunter „Hallo …“. Eine Seite mit der Karte <b>Was darf es sein?</b> (Liste und Knopf <b>Neuer Wunsch</b>), dem aufklappbaren Bereich <b>Mein Konto</b> und dem Datenschutzhinweis. Der Gast sieht nichts von deinem Lager, deinen Druckern oder Einstellungen.</li>
    <li><b>Neuer Wunsch:</b> ein Formular in vier Schritten (oben steht „Schritt 1 von 4“). Mit „Später weitermachen“ bleibt der Entwurf stehen. Den Text merkt sich der Browser auch nach dem Schließen, bis zu 30 Tage, ohne Dateien und Fotos. Abmelden und Absenden löschen ihn.
      <ol style="padding-left:5mm;margin:1mm 0">
        <li><b>Was soll gedruckt werden?</b> Der Titel ist Pflicht. Dazu kommen ein Link zum Modell (mit http oder https, freiwillig) oder eine eigene Datei (3MF oder STL).</li>
        <li><b>Farben und Anzahl:</b> Der Gast wählt bis zu vier Farben aus deinem Lager oder trägt eine andere Farbe mit Namen ein. Die Anzahl geht von 1 bis zur Grenze deines Gast-Zugangs. Die Funktion „Mehrere Farben je Wunsch“ (<i>Einstellungen › Funktionen</i>) lässt sich abschalten, dann nimmt auch die App nur eine Farbe an.</li>
        <li><b>Material:</b> Der Gast wählt aus deinem Lager oder antwortet „Weiß ich nicht, bitte beraten“. Dann stellt der Gast-Zugang ein paar Fragen zum Einsatz (drinnen, draußen, hitzefest, weich …) und macht einen Vorschlag, den er übernimmt oder durch eine eigene Wahl ersetzt. Wählt er nichts, sucht die Werkstatt das Material aus. Freiwillig gibt er an, wofür er das Teil braucht und bis wann er es gern hätte (Funktion „Termine am Druckwunsch“).</li>
        <li><b>Notiz und Zusammenfassung:</b> Notiz für die Werkstatt (freiwillig), Zusammenfassung, <b>Wunsch absenden</b>.</li>
      </ol>
      Nimmst du den Wunsch an, bleiben alle Farben erhalten, in der Projekt-Notiz und am Merkposten (Eintrag ohne Druckdatei) der Warteschlange.</li>
    <li><b>Dateien</b> (3MF oder STL, mit Größengrenze): Damit die App sie abholt, schaltest du „Gast-Zugang: Modelle der Gäste“ ein (ab Werk aus). Der Gast-Zugang selbst nimmt Dateien nur mit der Einstellung <code>GATEWAY_FILES=1</code> an.<br>Der Gast-Zugang prüft sie mit dem Virenscanner (ClamAV), wenn du ihn eingerichtet hast, und die App prüft sie nach dem Abholen noch einmal. Gäste können sie danach nicht mehr ansehen oder herunterladen. Unter Linux und Proxmox lädt ClamAV seine Virensignaturen, sobald der Gast-Zugang an ist. Nutzt du Druckwünsche ohne Gast-Zugang, schaltest du den Download mit <code>sudo systemctl enable --now clamav-freshclam</code> ein.<br>Hat deine App eine Datei abgeholt, liest der Gast „In der Werkstatt angekommen“. Das sagt nur, dass sie bei dir ist. Ob ein Virenscanner sie geprüft hat, steht bei dir am Wunsch. Dateien ohne Virenscan öffnet nur der Admin, und erst nach Bestätigung. Bricht Microsoft Defender die Prüfung mit einem Fehler ab, bleibt die Datei erhalten und gilt als nicht geprüft. Die Rolle „Nur ansehen“ bekommt Wunsch-Dateien nur unter neutralem Namen („Wunsch-&lt;Nr&gt;“ mit Endung), weil der Originalname einen Namen enthalten kann.</li>
    <li>Solange du einen Wunsch nicht angenommen hast, kann der Gast ihn <b>bearbeiten</b> oder <b>zurückziehen</b>. Auch nach dem Annehmen kann er ihn zurückziehen, mit einer Rückfrage, solange er noch nicht fertig, abholbereit oder abgeschlossen ist; die App speichert dazu eine Nachricht und setzt den Status, löscht aber nichts. Die Wunschzeile zeigt dir dann einen Hinweis, und an Warteschlange, Projekt und Tafel steht „Gast hat zurückgezogen“. Ob du sie löschst, entscheidest du. Der Gast antwortet im Feld <b>Nachricht an die Werkstatt</b> mit <b>Senden</b>.</li>
    <li>Die Seite holt alle 30 Sekunden im Hintergrund den neuen Stand. Kommt etwas Neues, trägt der Wunsch in der Liste den Punkt „Neue Nachricht“. Unter <b>Mein Konto</b>: Passwort ändern, Abmelden, <b>Meine Daten (Auskunft)</b> und Konto löschen. Wer sein Konto nicht mehr braucht, löscht es dort selbst (mit seinem Passwort), mit denselben Folgen wie beim Löschen durch dich (siehe unten).</li>
  </ul>

<h3>3. Wünsche bearbeiten</h3>

- **Rote Zahl** bei „Druckwünsche“ im Menü und unten an „Mehr“ (an „Wünsche“, wenn du den Bereich in die Leiste gelegt hast): neue, geänderte und zurückgezogene Wünsche, zu späte Änderungen und ungelesene Nachrichten, bis du sie gesehen oder entschieden hast (nur Admin und Werkstatt). Beim Admin zählen auch Terminvorschläge. Die Seite aktualisiert sich selbst, solange sie offen ist.
- Jeder Wunsch hat einen **Nachrichtenverlauf**. Du erscheinst dort mit dem Namen deiner Werkstatt, der Gast mit seinem Kontonamen. Ins Feld unter dem Verlauf schreiben, *Frage* oder *Info* wählen, *Senden*. Nach einer Frage steht ein offener Wunsch auf „Rückfrage“, eine Info lässt den Stand. Die Auswahl *Frage* oder *Info* gibt es auch nach dem Annehmen und nach „Gedruckt“, solange der Gast noch antworten kann. Vorgabe ist *Frage*. Der Wunsch bleibt dabei „Angenommen“ oder „Gedruckt“, die Frage wirft ihn nicht zurück. Der Gast sieht bei der Frage „Antwort erwartet“, bis er schreibt. Bei einer Info steht das nicht da. Wünsche lassen sich auf- und zuklappen; ungelesene Nachrichten tragen „neu“. Der Gast sieht den Stand in seinen Worten: „Eingegangen“, „Rückfrage der Werkstatt“, „Angenommen“, „n von m Teilen gedruckt“, „Fertig gedruckt“, „Abholbereit“, „Abgeholt“, „Abgelehnt“ oder „Zurückgezogen“. Eine Zeitleiste zeigt, wie weit der Wunsch ist.
- **API-Schlüssel und KI-Assistent** entscheiden bei Wünschen von Gästen nichts und schreiben nichts, was beim Gast ankommt (Antwort, Rückfrage, Annehmen, Ablehnen, Wunschtermin, „Fertig bis“). Die Stufe des Projekts dürfen sie ändern.
- **„Geändert“**: Der Gast hat Angaben, Fotos oder Dateien des Wunsches geändert. Eine Nachricht oder eine Antwort auf deine Frage ändert den Stand nicht, sie zählt als ungelesen. **✓ Gesehen** nimmt ihn aus der roten Zahl und lässt ihn offen. Der Gast merkt davon nichts. Den Knopf gibt es auch, wenn eine Änderung zu spät kam.
- **Annehmen** legt den Wunsch nur in die Warteschlange (Kapitel 10), ohne Projekt. Willst du später doch eines, steht an der angenommenen Wunschzeile **Projekt anlegen** (nicht für abgelehnte oder zurückgezogene Wünsche). **Als Projekt annehmen** macht gleich ein Projekt mit der Person daraus; ob es auf der Tafel steht, regelt dort der Haken **Auf der Tafel zeigen** (Kapitel 16). **Ablehnen** fragt vorher nach („Wunsch ablehnen?“). Dort schreibst du dem Gast, wenn du magst, einen Grund (höchstens 500 Zeichen). Er liest ihn auf seiner Wunschseite. Mit **Abbrechen** bleibt der Wunsch, wie er war. **Was kostet das?** rechnet einen Preis für den Freund (Kapitel 15).
- **Teile ändern:** Besteht ein Wunsch aus mehreren Teilen, führt die Karte eine Teile-Liste. Jede Zeile hat Anzahl, Material, Farbe und einen Stand (offen oder gedruckt). Tippst du am angenommenen oder gedruckten Wunsch auf **Teile ändern**, wählst du Material und Farbe je Zeile aus dem Lager.
  - **Aufteilen** macht aus 4× PLA weiß zum Beispiel 2× PLA weiß und 2× PETG rot. **+ Zeile hinzufügen** ergänzt einen Nachdruck. Die Summe der Zeilen ist die Anzahl des Wunschs, über 99 Teile geht es nicht. Mit **Gedruckt** an der Zeile markierst du sie einzeln, die Karte zeigt „3 von 4 gedruckt“. Sind alle Zeilen gedruckt, steht der Wunsch auf „Gedruckt“. Fügst du danach eine offene Zeile hinzu, springt er zurück auf „Angenommen“. Das Projekt dazu bleibt auf „Fertig“, und die Wunschkarte weist darauf hin. Stell es bei Bedarf selbst auf „In Druck“.
  - Ändern geht, bis der Gast den Wunsch abgeholt hat. Der Gast sieht die Liste auf seiner Wunschseite und jede Änderung als Eintrag, etwa „Geändert von der Werkstatt am 15.12.2026: 1 Teil jetzt PETG rot statt PLA weiß“, auf Wunsch mit deiner Notiz (höchstens 500 Zeichen). Seine Liste zeigt „Neue Nachricht“, bis er es gelesen hat. Ein Projekt aus dem Wunsch zieht mit, solange dort noch nichts gedruckt ist; jede neue Zeile bekommt einen eigenen Merkposten in der Warteschlange. Bei einem Wunsch mit einer einzigen Zeile ändert sich für dich nichts: derselbe Knopf, derselbe Dialog.
- **Gedruckt:** Kommt der Druck aus der Warteschlange, erledigt sich das von selbst. Ohne Warteschlange wählst du beim Erfassen des Drucks (oder später im Verlauf) „Für Druckwunsch“ mit dem Haken „Wunsch ist fertig“ oder tippst am Wunsch auf „Gedruckt“. Auch ohne Haken kommt er auf „Gedruckt“, wenn die beim Erfassen angegebenen „Teile auf der Platte“ alle offenen Teile abdecken. Hängt am Wunsch ein Projekt, das noch vor „Fertig“ steht, springt es mit auf **Fertig**, ganz gleich, auf welchem dieser Wege der Wunsch auf „Gedruckt“ kommt. Das geschieht genau einmal, im Moment des Wechsels. Stellst du das Projekt danach selbst zurück, bleibt es dort. Setzt du den Wunsch später zurück auf „Angenommen“, geht das Projekt auf die Stufe zurück, die es vor dem automatischen „Fertig“ hatte. Das gilt nur, wenn die App es auf „Fertig“ gesetzt hat und du die Stufe seitdem nicht geändert hast; mit Rechnung, Zahlung oder Übergabe am Projekt bleibt es auf „Fertig“. Projekte ohne Wunsch ändern sich nicht.
- **Was hat der Wunsch gekostet?** Am aufgeklappten Wunsch steht „Bisher gekostet“: alle Drucke im Projekt des Wunsches, auch Fehldrucke, auch wenn der Gast nichts zahlt. Nur du siehst das, der Gast nicht. Die Drucke stehen auch unter Projekte.
- **Abholung** (Funktion „Gast-Zugang: Abholung“, ab Werk aus): Bei einem Wunsch aus dem Gast-Zugang, der gedruckt ist, meldest du als Admin am Wunsch „Abholbereit“, schreibst einen Hinweis dazu, schlägst einen Tag und eine Uhrzeit vor oder bestätigst den Vorschlag des Gasts. Du kannst auch ein Foto vom fertigen Druck hochladen. Der Gast sieht all das im Gast-Zugang.
- **Termine:** Gäste können sich bei einem Wunsch einen Termin wünschen. Beim Annehmen prüft die App, ob bis dahin Platz ist, und schlägt den Termin unter **Fertig bis** vor. Ins Projekt kommt er, wenn du ihn setzt. **Fertig bis** setzt du direkt am Wunsch. Der Termin braucht ein Projekt: Hat der Wunsch noch keins, legt Layerholm dabei eines an. Am Wunsch steht außerdem „In Bearbeitung (n erledigt)“, sobald ein Druck zugeordnet oder ein Teil abgehakt ist. Gäste sehen im Gast-Zugang weder den Tag unter **Fertig bis** noch „In Bearbeitung“. Sie sehen dort den Stand ihres Wunschs, etwa „Angenommen“ oder „2 von 4 Teilen gedruckt“, und ihren eigenen Wunschtermin. Soll jemand den Liefertermin sehen, gib den Stand-Link des Projekts weiter (Funktion „Stand-Link für Kunden“).
- **+ Wunsch eintragen**: Wünsche, die dich anders erreichen, trägst du selbst ein. Du hast dieselbe Materialhilfe. Ist unter <span class="ui">Einstellungen › Funktionen</span> „Gast-Zugang: Wunsch für einen Gast eintragen“ an, wählst du im Dialog bei **Für Gast** einen Gast mit Konto. Dann ist es der Wunsch dieses Gasts: Er sieht ihn im Gast-Zugang mit dem Vermerk „Von der Werkstatt für dich eingetragen“, bekommt Stand, Termin, Nachrichten und das Foto vom fertigen Druck und darf ihn ändern oder zurückziehen wie einen eigenen. Foto, Farben, Material, Menge, Zweck, Notiz und Link gehen mit; ein Foto braucht die Funktion „Gast-Zugang: Fotos der Gäste“. Gesperrte, abgelaufene und gelöschte Gäste stehen nicht zur Auswahl. Ist der Gast-Zugang älter als die App, meldet Layerholm das und legt nichts an, auch keinen Wunsch bei dir.
- Benachrichtigungen (Telegram, ntfy, E-Mail, Home Assistant) nennen nur den Anlass (neuer Wunsch, Nachricht, Änderung, Rücknahme, Abholtermin, gelöschtes Gast-Konto), keine Namen und keinen Inhalt.

- **An Abholung erinnern** (Funktion, ab Werk aus): Liegt ein fertiger Druckwunsch oder ein fertiges Projekt länger als 7 Tage da, steht es oben unter *Druckwünsche* und *Projekte* und unter *Wartet auf dich*. Die Zahl der Tage änderst du dort. Die Meldung geht an dich, dem Gast schickt die App nichts.

### Gäste verwalten

- **Namen:** Groß- und Kleinschreibung zählt nicht, auch nicht bei Umlauten: „Jörg“ und „JÖRG“ sind derselbe Name.
- **Kontodauer:** Ein Konto im Gast-Zugang läuft eine feste Zeit ab dem Einlösen der Einladung oder gilt dauerhaft. Der Gast-Zugang löscht abgelaufene Konten nach 30 Tagen. Auf *Mehr › Gäste* verlängerst, sperrst oder löschst du Gäste jederzeit. **Dauerhaft** heißt: läuft nie ab, bleibt aber ein Gast.
- **Materialberatung ändern:** Mit der Funktion „Gast-Zugang: Katalog-Editor“ (ab Werk aus) änderst du unter *Mehr › Gäste › Materialberatung* die Fragen und Antworten, die ein Gast bei der Materialwahl sieht.
- **Löschen:** Löschst du einen Gast oder löscht er sein Konto selbst, entfernt die App Konto, Sitzungen, Einladungen, alle Wünsche (auch angenommene), Dateien, Fotos, Nachrichten, Termine, noch nicht gedruckte Einträge in der Warteschlange und Protokollzeilen mit seinem Namen.
  - Fertige Drucke bleiben in deiner Übersicht, aber ohne seinen Namen und ohne seine Dateien. Projekte, Drucke im Druckarchiv, erledigte Einträge der Warteschlange, Kosten und Rollenverbrauch verlieren Namen, Wunschnummer, Wunschtext, Datei, Vorschaubild, Kamerafoto und Zeitraffer und heißen dann „Projekt aus gelöschtem Wunsch“, „Druck aus gelöschtem Wunsch“ oder „Druckauftrag aus gelöschtem Wunsch“. Die Kopie der Datei im Druckarchiv löscht die App mit, außer ein anderer Druck braucht sie. Das gilt auch für die Kopie, die die App selbst in den Druckordner gelegt hat: Sie löscht sie, wenn der Inhalt noch gleich ist und kein anderer Eintrag die Datei braucht. Geänderte und fremde Dateien bleiben liegen.
  - Läuft der Gast-Zugang nicht, steht nach **Löschen** „Löschung steht aus“: Die App löscht Konto und Daten erst, wenn der Gast-Zugang wieder verbunden ist. Läuft er in der Zwischenzeit, kann sich der Gast dort noch anmelden. Ist der Gast-Zugang ausgeschaltet oder nicht eingerichtet, löscht die App ihren Teil sofort. Auf einer Rechnung bleibt der Name, weil du Geschäftsunterlagen aufbewahren musst. Ein Satz in deinen eigenen Notizen, der den Namen mitten im Text nennt, bleibt unverändert. Nur in den Schritten der Auftragszettel an seinen Wunschprojekten ersetzt die App den Namen.
  - Löscht ein Gast sein Konto selbst, bekommst du eine Meldung ohne Namen und ohne Wunschinhalte. Sie nennt, wie viele angenommene, noch nicht abgeholte Wünsche damit weggefallen sind. Abschalten kannst du sie bei den Benachrichtigungsarten („Ein Gast hat sein Konto gelöscht“).
- **Löschliste:** Sie enthält nur die Nummer und einen Prüfwert des Namens. Sie verhindert, dass eine zurückgespielte Sicherung gelöschte Gäste und ihre Daten zurückholt. Löschen sich Gäste selbst, bearbeitet die App höchstens 3 je Stunde. Weitere warten in einer Schlange und kommen in der nächsten freien Stunde dran, nichts verfällt. Alles steht im Ereignisprotokoll.
- **Internetadressen:** Der Gast-Zugang speichert die volle Adresse eines Gasts höchstens 7 Tage im Anmeldeprotokoll und löscht sie danach, auch wenn ein größerer Wert gespeichert war. Das Protokoll der App kürzt Adressen (die letzte Stelle fehlt). Beim Löschen eines Gasts verschwinden seine Einträge sofort.

### Zugang von außen

Ab Werk erreichen Gäste den Gast-Zugang nur aus deinem Heimnetz. Unter Docker und im Add-on erkennt er das Heimnetz nicht, dort kommt ab Werk kein Gast herein. Ob sie auch von unterwegs hereinkommen, wählst du auf <span class="ui">Mehr › Gäste</span> im Bereich **Zugang von außen**:

- **Aus (nur Heimnetz):** die Vorgabe. Von außen bekommt jeder Gast beim Anmelden die Meldung „nur Heimnetz“.
- **An, mit Zwei-Faktor (empfohlen):** Gäste melden sich mit Passwort und einem 6-stelligen Code aus einer Authenticator-App an. Den Code richten sie mit der Einladung ein. Wer das auslässt, kommt nur im Heimnetz hinein und braucht für unterwegs einen neuen Link von dir (*Zugang zurücksetzen*, vorher unter *Einstellungen › Funktionen* einschalten).
- **An, mit sicherem Passwort (ohne Zwei-Faktor):** Gäste brauchen ein langes Passwort, aber keinen Code. Das ist weniger sicher.

- **Lockern fragt nach.** Wechselst du von „Aus“ auf „An“ oder von Zwei-Faktor auf sicheres Passwort, fragt die Seite nach dem *Speichern* nach, und erst *Ja, lockern* übernimmt die Wahl. Verschärfen geht ohne Rückfrage.
- **Bestehende Installationen bleiben, wie sie sind.** Solange du nichts gewählt hast, ändert die App nichts am Gast-Zugang. Eine gewählte Stufe schickt sie nach jeder Änderung und nach jedem Neuaufbau des Gast-Zugangs erneut. Unter dem Knopf steht, was der Gast-Zugang gerade gesetzt hat. Ist er nicht erreichbar, sendet die App die Wahl beim nächsten Abgleich.
- Von außen erreichen Gäste nur den Gast-Zugang, und nur über einen HTTPS-Proxy mit Port 443 am Router. Die App selbst bleibt zu, die Modell-Bibliothek sehen Gäste nicht. Proxy, Portfreigabe, DynDNS-Name (fester Name trotz wechselnder Internetadresse) und Zertifikat richtest du nach dem Heft „Installation und Einrichtung“, Kapitel 12, ein. Die vollständige Anleitung liegt im Paket unter `gateway/HTTPS-GUIDE.md`. Passkey und Anmeldung per Fingerabdruck gibt es noch nicht.

<!--{div .tip .warn tight}-->
**Erprobt:** Beim Autor lief der Zugang von außen mit echten Gästen: FRITZ!Box-Freigabe, Caddy als Reverse-Proxy (Zwischenserver, der HTTPS übernimmt), HTTPS, Handy im Mobilfunk. **Ungeprüft:** Fotos und Dateien von echten Gästen, andere Router und Proxys. Lade zuerst nur Testgäste ein.
<!--{/div}-->

### Gäste, die auch Kunden sind

- Ab Werk nutzt du den Gast-Zugang nur für Freunde. Druckst du für Kunden, schaltest du das ausdrücklich ein: *Einstellungen › Drucken für andere › Gäste sind auch Kunden (geschäftlich)*. Dann trägst du ein **Impressum** und eine **Datenschutzerklärung** ein. Der Gast-Zugang zeigt beide öffentlich unter `/imprint` und `/privacy-statement`, mit Links unter der Anmeldung. Schaltest du den Schalter aus, gibt es die Seiten nicht mehr, und der Gast-Zugang löscht die Texte.
- Die Felder sind mit einem **Beispieltext** vorbefüllt. Er enthält Platzhalter in \[eckigen Klammern\], die du ersetzt. Solange noch einer drinsteht, zeigt die App einen Hinweis. Das Beispiel ist keine Rechtsberatung: Lass den Text prüfen, bevor du ihn nutzt.

<!--{div .tip .warn tight}-->
**Du bist verantwortlich:** Wer den Gast-Zugang aus dem Paket betreibt, ist selbst für ihn verantwortlich: für die Daten der Gäste, für Impressum und Datenschutzerklärung und für den Zugang von außen. Der Autor betreibt keinen Gast-Zugang und haftet nicht für deine. Die Beispieltexte ersetzen keine Prüfung.
<!--{/div}-->

<!--{div .tip .warn tight}-->
**Daten deiner Freunde:** Mit Gästen speicherst du Namen, Nachrichten und Fotos anderer Menschen. Trage unter *Einstellungen › Drucken für andere* den Namen deiner Werkstatt und einen Kontakt für Datenschutzfragen ein. Beides steht im Datenschutzhinweis, den deine Gäste sehen.

Der Hinweis nennt auch, wie lange Sicherungen Daten behalten (Vorgabe rund 13 Monate), dass eine Löschliste gelöschte Gäste auch nach dem Zurückspielen gelöscht hält, dass die Internetadresse nach 7 Tagen verschwindet und welche Dienste bei Zugang von außen Daten sehen: Reverse-Proxy, DynDNS-Anbieter und Zertifizierungsstelle. Er sagt auch, was der Gast-Zugang speichert, dass eingeschaltete Meldungsdienste (Telegram, ntfy, E-Mail, Webhooks) den Text der Meldungen sehen und welche Rechte der Gast hat.

Lösche Konten, die du nicht mehr brauchst. Der Hinweis ist eine Vorlage für den privaten Rahmen. Verkaufst du oder hast du viele fremde Gäste, prüfe oder lass prüfen, ob er ausreicht. Welche Pflichten im Einzelfall gelten, kann die App nicht beurteilen. Das ist keine Rechtsberatung.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k15}-->

<!--{div .keep}-->

## 15. Projekte, Kosten und Auswertung

<!--{.lead}-->
Projekte bündeln Drucke (z. B. „Werkstattwand“) und rechnen die Kosten zusammen. Die Auswertung zeigt, wohin Geld und Filament gehen.

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-projects.jpg" alt="Bildschirmfoto (PC): Projekte mit Summen" style="max-height:88mm"><figcaption><span class="chip">PC</span>Projekte mit Summen</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

- **Projekte**: Summe aller Drucke; bei „Ich verkaufe“ auch ein Preisvorschlag mit Marge. Große Listen laden seitenweise, die Suche läuft über alle Projekte. **Geplante Drucke** (Datei mit Anzahl): Die App prüft, ob das Filament für alles reicht, und setzt Fehlendes auf Wunsch auf den Einkaufszettel.
- **Für ein Projekt** (im Projekt unten der Knopf *Kalkulation*, bei „Ich verkaufe“ *Kalkulation / Angebot*; auch über *Mehr › Preis ausrechnen*): Stückzahl, eigene Arbeitszeit × Stundensatz, Extras (Verpackung, Versand) und, nur beim Verkaufen, Marge und MwSt. eintragen. Die App rechnet Selbstkosten, **Stückpreis** (auf Wunsch aufgerundet, z. B. auf 0,50 €) und Gesamtpreis. Grundlage sind die erfassten Drucke; solange noch nichts gedruckt ist, schätzt sie die Druckkosten aus den **geplanten Dateien** (Gramm und Zeit aus dem Slicer, Material zum Preis der passenden Rolle). Beim Verkaufen gibt *Angebotstext kopieren* einen kurzen Text ohne die eigenen Kosten, z. B. für eine Nachricht. Standard-Stundensatz und MwSt.: *Einstellungen › Preise für die Berechnung* (MwSt. 0 = Kleinunternehmer/privat).
- **Ausgaben & Verbrauch** (*Mehr › Auswertung*): Ausgaben nach Kategorie und im Zeitverlauf, Filament nach Material und Hersteller, Filament-Verbrauch, Druckkosten und Fehldrucke, „Wo hakt es?“ (Probleme, also Fehldrucke, Teilweise und Mängel, nach Druckplatte, Hotend und Material mit Grund). Druckstunden, Filament und Druckkosten je Monat stehen im Reiter *Druckstatistik*. Oben wählst du den **Zeitraum** (aktueller oder letzter Monat, letzte 6 oder 12 Monate, ein Jahr oder ein Monat, alles); er gilt gemeinsam für *Ausgaben & Verbrauch*, *Druckstatistik* und *Ausgaben* und wird gemerkt. Lagerbestand, Reichweite und Garantien zeigen immer den Stand von heute. **Diagrammart:** Unter *Ausgaben & Verbrauch* wählst du über jedem Diagramm *Balken*, *Linie*, *Fläche* oder, wo es um Anteile geht (Kategorien, Material), *Torte*. Tippst du auf einen Balken, einen Punkt oder ein Stück, steht der Wert darunter. Unter dem Diagramm gibt es die Werte als Tabelle. Die Wahl gilt je Diagramm und Konto und bleibt nach dem Neuladen.
- **Kosten je Drucker**: Anschaffung, zugeordnetes Zubehör, Ersatzteile, Hotends und Druckplatten, Filament und Strom je Drucker, dazu die laufenden Kosten pro Druckstunde. Zuordnen: bei Ausgaben, Hotends oder Druckplatten *Gehört zu Drucker* wählen. Jeder Drucker hat seine eigene Platte „liegt im Drucker“, die beim Buchen vorbelegt wird. Unter <span class="ui">Mehr › Auswertung › Ausgaben</span> filterst du oben nach Drucker und Zeitraum. Wie Strom und Verschleiß in die Kosten eingehen: Kapitel 19.

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-analysis.jpg" alt="Bildschirmfoto (PC): Ausgaben &amp; Verbrauch" style="max-height:92mm"><figcaption><span class="chip">PC</span>Ausgaben &amp; Verbrauch</figcaption></figure>

<!--{/div}-->

### Auftragszettel

Ein Zettel je Projekt für eine Bestellung. Ab Werk aus: *Einstellungen › Funktionen › Auftragszettel* (braucht Projekte). Du öffnest ihn im Projekt mit **Auftragszettel**.

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-slip.jpg" alt="Bildschirmfoto (PC): Auftragszettel"><figcaption><span class="chip">PC</span>Auftragszettel</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-slip.jpg" alt="Bildschirmfoto (Handy): Auftragszettel"><figcaption><span class="chip m">Handy</span>Auftragszettel</figcaption></figure>

<!--{/div}-->

- Auf dem Zettel stehen Kunde, Projekt, Termin, die Teile mit Material, Farbe und „x von y gedruckt“, deine Notiz und die Schritte. Preise stehen nicht drauf.
- Du hakst Schritte ab, die App zeigt Datum und Namen. *Gedruckt* hakt sie selbst ab, sobald die Stückliste vollständig ist. Die Vorgabe der Schritte änderst du in den Einstellungen in der Gruppe *Auftragszettel*.
- *Versendet oder abgeholt* fragt nach, schließt das Projekt ab und setzt den Druckwunsch auf abgeholt.
- Versanddienst, Sendungsnummer und Datum trägst du selbst ein. Die App fragt bei keinem Dienst nach und schickt dem Kunden nichts.
- **Zettel drucken** liefert eine A4-Seite mit Kästchen und QR-Code. Wer ihn scannt, muss angemeldet sein. Mehrere Zettel druckst du in der Projektliste mit *Auftragszettel drucken*.

**Lizenz-Hinweis** (ab Werk aus, braucht die Modell-Bibliothek): Die App zeigt beim Kalkulieren mit Verkaufspreis, im Projekt mit Kunde oder Verkauf und beim Buchen in *Fertige Teile*, was die eingetragene Lizenz der Datei sagt. Steht in der Datei nichts, siehst du nichts, und das erlaubt dir keinen Verkauf. Keine Rechtsberatung.

### Was kostet das?

<!--{div .pair .short style="--qh:80mm"}-->

<figure class="desk"><img src="../booklets/images/desk-what-costs.jpg" alt="Bildschirmfoto (PC): Was kostet das?, eine runde Summe für Freunde"><figcaption><span class="chip">PC</span>Was kostet das?, eine runde Summe für Freunde</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-what-costs.jpg" alt="Bildschirmfoto (Handy): Was kostet das?"><figcaption><span class="chip m">Handy</span>Was kostet das?</figcaption></figure>

<!--{/div}-->

- Bei „Für Freunde“ und „Ich verkaufe“ (Funktion „Was kostet das?“): auf der *Startübersicht*, am Druckwunsch, im Projekt und unter *Schnell rechnen*. Slicer-Datei wählen oder Gramm und Druckzeit eintippen, Drucker und Material wählen, heraus kommt eine **runde Summe** wie „ca. 4 €“. Die Druckzeit tippst du als „2:30“ oder „2,5“ ein. Kann die App eine Eingabe nicht lesen, sagt sie das und zeigt keinen Preis.
- Öffnest du das Fenster unter *Schnell rechnen*, rechnet es mit der dort gewählten Rolle und den Werten von *Schnell rechnen*. „Genau“ ergibt dann denselben Betrag. Sonst nimmt die App den mittleren Preis aus dem Lager und schätzt fehlende Werte nach dem Druckermodell.
- Strom und Fehldrucke lassen sich abschalten, Arbeitszeit kommt nur auf Wunsch dazu; die Rundung ist wählbar. Der **Freundschaftspreis** rechnet nur das Material (abgerundet, mindestens 1 €). „Genau“ zeigt den Betrag ohne „ca.“.
- Das Ergebnis lässt sich teilen oder als Text kopieren; die Aufschlüsselung schickst du nur mit, wenn du sie anhakst.

### Maßstab-Rechner

Unter *Mehr › Selten gebraucht › Maßstab* rechnest du aus zwei Maßen die Prozent für den Slicer. Trage das Ist-Maß ein, das dein Modell jetzt hat, und das Soll-Maß in Millimetern. Die Seite zeigt sofort die Skalierung, zum Beispiel 48 mm auf 50,5 mm ergibt 105,21 %. Das geht für das ganze Modell und einzeln für Breite (X), Tiefe (Y) und Höhe (Z). Für eine einzelne Achse löst du im Slicer die Verhältnis-Sperre und trägst den Wert dieser Achse ein. Der Bereich *Aus einem Verhältnis* rechnet 1:x in Prozent um: 1:87 sind 1,15 %. Gibst du zusätzlich ein Maß am Vorbild an, nennt die Seite das Modell-Maß. Der Rechner arbeitet nur auf deinem Gerät und spricht keinen Drucker an. Ausschalten kannst du ihn unter *Einstellungen › Funktionen › Maßstab-Rechner*.

### Unkostenbeitrag und Fortschritt

- **Unkostenbeitrag** (Funktion, bei „Für Freunde“): was dir ein Freund für einen Druck gegeben hat, als Notiz am Projekt oder frei. Die Jahressumme siehst nur du. Das ist keine Rechnung und keine Buchhaltung.
- **Fortschritt** am Projekt: offen → gedruckt → übergeben (abgeholt oder verschickt). Gehört das Projekt zu einem Druckwunsch, sieht der Gast den Stand in seinem Gast-Bereich.
- **Für wen:** Wähle im Druck die Person. *Auswertung › Druckstatistik › Je Person* zeigt Drucke, Filament und Kosten je Person (Funktion „Verbrauch je Person“).

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-costs.jpg" alt="Bildschirmfoto (PC): Ausgaben, filterbar nach Drucker" style="max-height:120mm"><figcaption><span class="chip">PC</span>Ausgaben, filterbar nach Drucker</figcaption></figure>

<!--{/div}-->

### Jahresrückblick

*Mehr › Auswertung › Jahresrückblick*: Drucke, Kilogramm, Druckzeit, Kosten, gekaufte und leer gedruckte Rollen, Filament je Monat, Lieblingsfarben, Materialien, meistgedruckte Modelle, Drucker im Vergleich, längster und schwerster Druck.

### Monatsrückblick

*Mehr › Auswertung › Monatsrückblick*: Dein Druckmonat als Karten. Du siehst Drucke, Druckstunden, Filament in Kilogramm mit den Farben, Kosten, beliebteste Farbe und Material, längsten Druck und Erfolgsquote. Mit den Monatsknöpfen oben holst du frühere Monate. Unter jeder Karte speicherst du mit *Als Bild speichern* eine PNG-Datei. Das Bild entsteht auf deinem Gerät und geht nirgendwohin. Auf den Karten stehen keine Namen von Drucken, Gästen oder Kunden. Hat dein Strommesser Werte vom eigenen Strom, nennt die Kostenkarte die Kilowattstunden aus deiner Anlage. Das ist an einer echten Solaranlage noch ungeprüft. Abschalten: *Einstellungen › Funktionen › Auswertung › Monatsrückblick*.

### Abzeichen

*Mehr › Auswertung › Abzeichen*: Meilensteine deiner Werkstatt. Dazu gehören dein erster Druck, 10, 100 und 1000 Drucke, 1, 10 und 100 kg Filament, 100 Druckstunden, die erste leere Rolle, die erste Wägung mit der Waage und 30 Tage ohne Fehldruck. Für den letzten zählen mindestens 10 Drucke in dieser Zeit. Die Abzeichen gehören zur Werkstatt und gelten für alle, die sie nutzen. Ein Abzeichen bleibt, auch wenn du alte Drucke löschst. Erreichst du eins, zeigt jedes Gerät einmal einen kurzen Hinweis. Die App rechnet alles aus deinen eigenen Daten und sendet nichts nach außen. Abschalten: *Einstellungen › Funktionen › Auswertung › Abzeichen*.

<!--{/section}-->

<!--{section .kap #k16}-->

<!--{div .keep}-->

## 16. Verkaufen: Kunden, Rechnungen, Mahnungen

<!--{.lead}-->
Nur bei „Ich verkaufe“ (Kapitel 3): Kunden, Angebote, Rechnungen, Mahnungen und das Rechnungsausgangsbuch, im Menü unter *Geld*. Die Tafel und der Kalender stehen auch ohne Verkaufen zur Verfügung.

Beta: Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater.

<!--{/div}-->

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-invoices.jpg" alt="Bildschirmfoto (PC): Rechnungen &amp; Mahnungen: Kennzahlen oben filtern beim Antippen" style="max-height:120mm"><figcaption><span class="chip">PC</span>Rechnungen &amp; Mahnungen: Kennzahlen oben filtern beim Antippen</figcaption></figure>

<!--{/div}-->

### Tafel, Kalender und Kunden

- **Tafel** (*Mehr › Tafel &amp; Kalender*; ohne „Ich verkaufe“ heißt die Kachel *Projekte: Tafel &amp; Kalender*): Projekte wandern durch Anfrage → Angebot → In Druck → Fertig → Abgeholt/verschickt. Am PC per Ziehen in eine andere Spalte, am Handy Karte antippen › „Verschieben nach …“. Je Spalte Anzahl und offener Betrag (gibt es eine Rechnung, das, was auf ihr noch fehlt); Suche, Schnellfilter „unbezahlt“/„überfällig“ und eine Listenansicht. **Kalender:** Liefertermine als Tag, Woche oder Monat; zu volle Tage sind rot. Am Handy zeigt der Monat je Tag einen Balken mit der Anzahl. Tippst du darauf, siehst du die Projekte des Tages.

<!--{div .pair style="grid-template-columns:140mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-board.jpg" alt="Bildschirmfoto (PC): Tafel: Karten mit Preis, Termin und bezahlt" style="max-height:78mm"><figcaption><span class="chip">PC</span>Tafel: Karten mit Preis, Termin und bezahlt</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-calendar.jpg" alt="Bildschirmfoto (PC): Kalender mit Lieferterminen" style="max-height:86mm"><figcaption><span class="chip">PC</span>Kalender mit Lieferterminen</figcaption></figure>

<!--{/div}-->

- **Kunden** (*Mehr › Geld › Kunden*, Kundenkarte): Name/Firma, Ansprechpartner, Anschrift, Land, E-Mail, Telefon, USt-IdNr., Leitweg-ID/Ihr Zeichen und ein eigener Steuersatz. Dazu die **Kundenart**: Privatperson (Vorgabe), Firma, Verein oder Behörde. Sie bestimmt die Mahngebühren. Die **E-Mail-Adresse** trägt nur ein Admin ein oder ändert sie, damit keine Belege an fremde Adressen gehen. Für Werkstatt ist das Feld gesperrt. Auch die Kundenart ändert nur ein Admin, bei Firmen, Vereinen und Behörden außerdem Name und Anschrift. Den Rest der Karte speichert Werkstatt wie gewohnt. Jeder Kunde bekommt eine feste **Kundennummer** (K0001 …). Die Karte zeigt Projekte, Belege, was offen ist und den Umsatz je Kunde. Mit **Projekt anlegen** und **Rechnung stellen** geht es von dort direkt weiter. Für Admins außerdem *Auskunft herunterladen* (Stammdaten, Projekte, Belege mit Empfänger, Zahlungen, Mahnungen und verschickte Mails als Datei) und *Anonymisieren* (löscht Name und Kontaktdaten, auch in den Projekten des Kunden, in den Beschriftungen der Angebotsfotos und den Zahlungsnotizen, dazu Notizen an Unkostenbeiträgen und an Buchungen fertiger Teile, die den Namen nennen; Rechnungen und Mahnungen bleiben unverändert, weil du sie aufbewahren musst, ein anonymisierter Kunde bleibt auch nach dem Zurückspielen einer Sicherung anonym).
- **Welche Projekte auf der Tafel stehen** (Funktion „Tafel nur für ausgewählte Projekte“, Standard an): Projekte aus Druckwünschen stehen von selbst darauf, selbst angelegte Kosten-Projekte wie eine Kalibrierung nicht (bei „Ich verkaufe“ schon). Im Projekt entscheidet der Haken **Auf der Tafel zeigen**. Schaltest du die Funktion aus, stehen alle Projekte auf der Tafel.
- **Stand-Link** (Funktion „Stand-Link für Kunden“, ab Werk aus): ein Link je Projekt. Darüber sieht der Kunde ohne Anmeldung nur Name, Stand, Termin und Fortschritt. Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr. Öffnest du das Projekt wieder, gilt derselbe Link wieder.

### Testmodus: erst alles ausprobieren

Bevor deine erste echte Rechnung rausgeht, spielst du alles durch: Kunde, Angebot, Rechnung, Teilzahlung, Storno, Gutschrift und Mahnungen. Du schaltest den Test ein, wenn du „Ich verkaufe“ wählst, oder später unter <span class="ui">Einstellungen › Rechnungen &amp; Angebote › Testmodus</span>. Das kann nur ein Admin.

<figure class="desk"><img src="../booklets/images/desk-test-mode.jpg" alt="Bildschirmfoto (PC): Das Fenster vor dem Einschalten: was im Test gilt und was beim richtigen Start gelöscht wird"><figcaption><span class="chip">PC</span>Das Fenster vor dem Einschalten: was im Test gilt und was beim richtigen Start gelöscht wird</figcaption></figure>

- **Daran erkennst du den Test:** Auf den Seiten und Fenstern rund ums Verkaufen steht der Hinweis „Testmodus“. Testnummern beginnen mit `TEST-` (Kunden mit `TEST-K`). Auf PDF und E-Rechnung steht „TEST, keine gültige Rechnung“.
- **Mails** gehen nur an die E-Mail-Adresse aus deinen Rechnungsangaben, ohne diese an die Absender-Adresse des Mailservers. Der Betreff beginnt mit „TEST“.
- **Zahlen:** Testbeträge stehen nicht in der Jahresliste, im Monatsbericht, im Belegarchiv und in der Datenauskunft für Kunden. In der Kundenkarte zählen sie mit, solange der Test läuft.
- **Mahnen:** Eine Testrechnung kannst du sofort mahnen, auch wenn sie noch nicht fällig ist.
- **Richtig starten:** Tippe im Hinweis auf „Richtig starten“. Die App nennt die Zahlen, du setzt den Haken. Dann sichert sie die Daten und löscht Testrechnungen, Gutschriften, Stornos, Zahlungen, Mahnungen und Testkunden. Sie kommen nicht in den Papierkorb. Projekte, Drucke, Rollen, Wünsche, deine bisherigen Kunden und deine Einstellungen bleiben. Rechnungsnummer, „bezahlt“, Stufe und Testkunde an deinen Projekten setzt die App zurück. Was du selbst geändert hast, bleibt.
- **Danach** bekommt deine erste Rechnung die erste echte Nummer. Sobald es eine echte Rechnung oder Rechnungsnummer gibt, lässt sich der Test nicht mehr einschalten.
- Wechselst du im Test auf „Nur für mich“ oder „Für Freunde“, bleiben die Testdaten gekennzeichnet und der Test läuft beim Zurückwechseln weiter.
- **Vor einem Zurück auf eine ältere Version** beende den Test. Ältere Versionen zeigen Testrechnungen sonst wie echte. Der Rückweg unter Linux löscht die Testdaten selbst, bei Docker und Home Assistant passiert das nicht.

### Rechnungsangaben und Pflichtangaben

- *Einstellungen › Rechnungen &amp; Angebote*: Name/Firma, Inhaber, Anschrift in Feldern, E-Mail, Telefon, Steuernummer und/oder USt-IdNr., „Kleinunternehmer nach § 19 UStG“, Handelsregister (nur Firmen), IBAN (wird geprüft), BIC, Bank, Kontoinhaber, Zahlungsziel, Fußzeile und Logo. Hast du „Ich verkaufe“ gewählt und noch keinen Steuersatz festgelegt, steht hier ein Hinweis. Angebote mit 0 % ohne Kleinunternehmer-Haken erstellt die App nicht.
- Oben zeigt die App, ob alle **Pflichtangaben** da sind (§ 14 UStG: Name und Anschrift von dir und vom Kunden, Steuernummer oder USt-IdNr., Datum, fortlaufende Nummer, Menge und Art, Leistungsdatum, Netto, Steuersatz und Steuer, oder der Hinweis auf § 19 UStG) und was für die XRechnung noch fehlt. Ohne Pflichtangaben lässt sich keine Rechnung stellen.
- **Kleinbetragsrechnung** bis 250 € brutto: Kunde und Steuernummer dürfen fehlen (z. B. Barverkauf auf dem Markt).

### Angebot, Rechnung, Storno und Gutschrift

- **Angebot**: im Projekt „Angebot drucken“ oder „Angebot als PDF“, gültig 30 Tage. Hast du am Projekt einen vereinbarten Preis eingetragen, nennen Angebot und Rechnung genau diesen Betrag. Ohne ihn nimmt das Angebot das Ergebnis der Kalkulation. Ein neuer Preis gilt, sobald das Projekt gespeichert ist.
- **Verkaufskanal und Verpackung** (Funktion *Verkaufskanäle und Verpackung*, ab Werk aus): Unter *Einstellungen › Rechnungen & Angebote › Verkaufskanäle* legst du Kanäle an. Jeder hat einen Namen, Prozent vom Preis und einen festen Betrag (höchstens 20 Kanäle, Prozent bis 50, fester Betrag bis 100 €). In der Kalkulation wählst du Kanal und Verpackung. Die Kalkulation rechnet die Gebühren in den Preis ein: Endpreis = (Preis + Verpackung + fester Betrag) / (1 − Prozent). Sie zeigt auch, was dir nach den Gebühren netto über den Selbstkosten bleibt. Die Summe im Angebot und in der Rechnung bleibt gleich. Verpackung und Gebühren stehen als eigene Zeilen darin, die Ware ist der Rest. Sind beide zusammen so hoch wie der ganze Preis, lehnt die App das ab. Kanal und Verpackung speichert das Projekt. Nach der Rechnung kannst du sie nicht mehr ändern.
- **Produktfotos im Angebot** (Funktion „Produktfotos im Angebot“ unter *Einstellungen › Funktionen*, ab Werk aus): Im Projekt öffnest du *Produktfotos …*. Dort legst du bis zu 6 Fotos mit Beschriftung ab, zum Beispiel „Halter in Petrol“. Das Angebot führt jedes Foto als eigene Position ohne Preis auf, im PDF, in der Druckansicht und in der E-Mail. Die Fotos bleiben in der Datenbank, wandern mit jeder Sicherung und verschwinden mit dem Projekt. Die App verkleinert jedes Foto auf dem Gerät, der Server entfernt Ort und Gerät der Aufnahme. Es gibt nur JPEG, höchstens 400 KB je Foto. Holst du ein gelöschtes Projekt aus dem Papierkorb zurück, kommt es mit seinen Fotos zurück. Löschst du es dort endgültig, sind auch die Fotos weg.
- **Rechnung stellen**: im Projekt „Rechnung stellen“, Leistungsdatum, optional „Ihr Zeichen/Leitweg-ID“ und ein Hinweis. Die Nummer ist Jahr und laufende Nummer (2026-001 …; je Jahr ab 001, nie doppelt), für Rechnungen, Stornos und Gutschriften gemeinsam. Auf der Rechnung stehen Netto, Umsatzsteuer und Brutto (bei Kleinunternehmern der Hinweis auf § 19 UStG), das Fälligkeitsdatum und die Bankverbindung.
- **Eingefroren:** Alle Angaben der Rechnung werden beim Stellen festgehalten, Nachdrucke und XRechnung zeigen genau das, auch wenn sich Kunde oder Absender später ändern. Im Projekt sind danach Name, Kunde, Preis und Kalkulation gesperrt; Projekte und Kunden mit Belegen lassen sich nicht löschen.
- **Stornieren** (Beleg öffnen › „Stornieren“, mit Grund): Es entsteht eine **Stornorechnung** mit eigener Nummer über den Rechnungsbetrag (abzüglich schon erteilter Gutschriften). Die Rechnung bleibt erhalten, das Projekt ist danach wieder frei. Korrigiere den Preis und stelle die Rechnung neu. Hatte der Kunde schon gezahlt, ganz oder zum Teil, zählt das Geld für die neue Rechnung: Sie nennt den erhaltenen Betrag und verlangt nur den Rest. Zurückgezahltes Geld zählt nicht noch einmal.
- **Gutschrift** (Beleg öffnen › „Gutschrift“): für einen Teilbetrag, z. B. Preisnachlass wegen Mängeln. Sie bezieht sich auf die Rechnung und mindert den offenen Betrag.
- **XRechnung (XML)** bei jedem Beleg: E-Rechnung nach XRechnung 3.0; Storno und Gutschrift beziehen sich auf die Rechnung. Dafür braucht es zusätzlich deine E-Mail und Telefonnummer sowie E-Mail und Anschrift des Kunden. Testbelege (Rechnung, Storno, Gutschrift, Kleinunternehmer, Lieferung ins Ausland) haben am 25.12.2026 das amtliche Prüfprogramm der KoSIT bestanden (XRechnung 3.0.2). Ob das Portal deines Kunden sie annimmt, ist nicht getestet.
- **Kunden im Ausland:** Land (und bei Firmen die USt-IdNr.) in der Kundenkarte eintragen. Beim Stellen schlägt die App die Steuerart vor: Firma in einem anderen EU-Land mit USt-IdNr. → *steuerfreie innergemeinschaftliche Lieferung*; Kunde außerhalb der EU → *steuerfreie Ausfuhrlieferung*; Privatkunde in der EU → normal mit deutscher Umsatzsteuer. Steuerfrei heißt: Der vereinbarte Preis ist der Nettobetrag. Die Rechnung trägt den gesetzlichen Hinweis. Für die innergemeinschaftliche Lieferung brauchst du und der Kunde je eine USt-IdNr.; die Rechnung nennt beide. Innergemeinschaftliche Lieferungen gehören in die Zusammenfassende Meldung, für die Ausfuhr braucht es einen Nachweis.
- **Wann eine E-Rechnung Pflicht ist:** Empfangen müssen sie alle Unternehmen seit 2025. Ausstellen bei Rechnungen an Firmen im Inland ab 2027 Unternehmen mit mehr als 800.000 € Vorjahresumsatz, ab 2028 alle. Ausgenommen: Kleinunternehmer, Kleinbeträge bis 250 € und Rechnungen an Privatleute. Ein PDF ist keine E-Rechnung. Stand: November 2026. Keine Steuerberatung. Frag im Zweifel nach.

### Rechnungsausgangsbuch und Zahlungen

- *Mehr › Geld › Rechnungen &amp; Mahnungen*: alle Rechnungen, Stornorechnungen und Gutschriften mit Kunde, Betrag und Status **offen, teilweise bezahlt, überfällig, bezahlt, storniert** oder **Erstattung offen**. Oben die Summen (berechnet, Gutschriften/Storno, bezahlt, offen, davon überfällig), Filter nach Jahr und Status, Suche nach Rechnungsnummer, Kunde oder Projekt, „CSV“ für Steuerberatung oder Tabellenprogramm. Sind Rechnungen aus anderen Jahren noch offen, stehen Zahl und Betrag über den Summen; **Alle Jahre zeigen** öffnet sie. *Neue Rechnung* sucht Kunde oder Projekt. Fehlt ein passendes, legt **Neues Projekt anlegen** es mit Kunde und Preis an und führt danach zu *Rechnung stellen*.
- **Formate und Versand:** Das **PDF** ist der Normalfall. Verlangt der Kunde eine E-Rechnung, nimmst du das **ZUGFeRD-PDF** (PDF mit Daten, für Firmen) oder die **XRechnung** (nur Daten, XML, für Behörden). Das Format für Mail und Belegarchiv stellst du unter *Rechnungen &amp; Angebote* ein. Mit der Funktion „E-Mail“ verschickt die App Belege direkt, mit Textbausteinen.
- **Zahlung eintragen**: Beleg antippen, Betrag, Datum und Art (Überweisung, Bar, PayPal …) eintragen, auch Teilzahlungen. Sind Mahngebühren offen, schlägt die App Rechnung und Gebühr als eine Summe vor. Dieselbe Zahlung, Gutschrift oder Mahnung kurz hintereinander zweimal abgeschickt (Doppelklick) legt die App nur einmal an. Ist alles bezahlt, steht das Projekt auf „bezahlt“. War das Projekt schon bezahlt, bevor du die Rechnung stellst, steht darauf „Betrag erhalten am …“ statt der Bitte um Überweisung. Eine falsch erfasste Zahlung nimmst du mit „Zurücknehmen“ (Gegenbuchung mit Grund) zurück, die App löscht sie nicht. Das darf wie Storno und Gutschrift nur ein Admin. Hat der Kunde nach einem Storno oder einer Gutschrift zu viel gezahlt, steht „Erstattung offen“; die Rückzahlung trägst du beim Storno- oder Gutschrift-Beleg ein.
- **Einnahmen und Ausgaben im Jahr** (ab Werk aus, *Einstellungen › Datensicherung &amp; Export*): Einnahmen zählen nach Zahlungseingang (Zahlungen zu Rechnungen, Rückzahlungen werden abgezogen) mit Spalte „darin USt“, dazu Projekte ohne gültige Rechnung (auch nach einem Storno), die als bezahlt markiert sind, mit dem Steuersatz aus Kalkulation oder Kunde; Ausgaben aus Kosten und gekauften Rollen. Deckt schon gezahltes Geld nach einer Gutschrift oder nach einem Storno mit einbehaltener Gebühr eine offene Mahngebühr, trägt die Liste eine Zeile „Korrektur“ ein: Betrag 0 €, nur die USt sinkt, weil die App auf Mahngebühren keine USt rechnet. Nimmst du eine Zahlung zurück, kann Geld zur Rechnung zählen, das bisher die Gebühr deckte. Dann erhöht eine Korrekturzeile die USt. So passt die USt der Liste an jedem Tag zu dem Geld, das zur Rechnung zählt. Nur eine Aufstellung, keine Steuerberatung.

### Mahnungen

- Reiter *Mahnungen*: überfällige Rechnungen mit der jeweils nächsten Stufe, **Zahlungserinnerung**, **1. Mahnung**, **2. Mahnung**. Du stellst Wartezeit und Gebühr je Stufe und eine gemeinsame Zahlungsfrist ein (höchstens drei Werte). Die Wartetage zählen bei der Erinnerung ab Fälligkeit, danach ab der vorigen Stufe. Sie dürfen von Stufe zu Stufe nicht kleiner werden (Vorgabe 7; 14; 14), die Frist ist ab Werk 10 Tage. Gebühren sind nie negativ; die Mahnung gibt es als PDF oder per E-Mail. Gemahnt werden kann erst nach Fälligkeit; die App meldet jede fällige Stufe einmal.
- **Mahngebühren nach Kundenart:** Die Zahlungserinnerung ist immer gebührenfrei. Bei **Privatpersonen und Vereinen** nur tatsächliche Kosten, zusammen höchstens 5 € je Rechnung. Bei **Firmen und Behörden** nur die Pauschale nach § 288 Abs. 5 BGB (einmal je Rechnung, höchstens 40 €). Der Mahnungs-Dialog zeigt den Höchstbetrag und den Grund.
- Beim Storno entfallen die Mahngebühren. Schon gezahlte lassen sich mit erstatten, außer du hakst im Storno-Fenster *Mahngebühren einbehalten* an (Kunde war im Verzug).

<!--{.small}-->
Die Grenzen sind vorsichtig gewählt und keine Rechtsberatung. Frag im Zweifel Steuerberatung oder Anwalt.

<!--{div .tip tight}-->
**Aufbewahrung, deine Verantwortung:** Für die Sicherung und die ordnungsgemäße Aufbewahrung deiner Rechnungen und Belege bist du selbst verantwortlich. In Deutschland sind Rechnungen und Buchungsbelege in der Regel **8 Jahre**, Bücher, Aufzeichnungen und Jahresabschlüsse **10 Jahre** aufzubewahren, unverändert und jederzeit lesbar. Was genau für dich gilt, sagt dir deine Steuerberatung. Die App hilft (Sicherung, Kopie auf NAS, Belegarchiv), ersetzt das aber nicht. Keine Rechtsberatung.
<!--{/div}-->

### Belegarchiv auf dem NAS

Funktion „Belegarchiv auf NAS / Freigabe“ (Standard aus), eingerichtet unter *Einstellungen › Datensicherung &amp; Export › Aufbewahrung und Belegarchiv* (nur Admin):

- **Belege als Dateien:** jede Rechnung, Stornorechnung, Gutschrift und Mahnung als PDF, je nach *Rechnungsangaben › E-Rechnung* zusätzlich als XRechnung (XML) oder gleich als ZUGFeRD-PDF, in `Belege\2026\` usw. Dateiname: Datum, Art, Nummer, z. B. `2026-03-14_Rechnung_2026-012.pdf`. Eine Datei, die schon dort liegt, wird **nie überschrieben**. Hat eine gleichnamige Datei einen anderen Inhalt (z. B. von Hand geändert), bleibt sie, wie sie ist, und die App meldet es.
- **Kundendaten:** Kunden, Projekte mit Kunde und Rechnungsausgangsbuch als CSV in `Kundendaten\Datum_Uhrzeit\`. Wegen des Datenschutzes bleiben nur so viele Stände wie eingestellt (Vorgabe 8); ältere löscht die App, aber nur ihre eigenen Ordner und nur, wenn darin keine fremden Dateien liegen.
- **Ziel:** vorgeschlagen ist dieselbe Freigabe wie bei der *Kopie auf Netzlaufwerk / NAS*; ein eigenes Ziel geht genauso (Freigabe `\\nas\buchhaltung` mit Benutzer/Passwort oder ein Ordner wie `/mnt/belege`). Das Passwort bleibt auf dem Rechner der App.
- **Wann:** Belege *nach jedem neuen Beleg* (Vorgabe), täglich, wöchentlich oder nur mit *Jetzt sichern*, mit gewählter Uhrzeit; Kundendaten täglich oder wöchentlich (Vorgabe: sonntags 3:30). Getrennt, weil Belege bald nach dem Erstellen draußen liegen sollen, ein Kundendaten-Stand aber ältere verdrängt. Dazu *Verbindung testen* und *Jetzt sichern*.
- **Status:** Darunter steht, wann zuletzt abgelegt wurde, wie viele Dateien neu sind und ob etwas schiefging; ebenso in *Mehr › Status & Updates* und als Home-Assistant-Sensor „Belegarchiv Problem“. Fehler und nicht überschriebene Dateien kommen als Benachrichtigung „Belegarchiv“.

<!--{/section}-->

<!--{section .kap #k17}-->

<!--{div .keep}-->

## 17. Wartung, Reparaturen und Kaufbelege

<!--{.lead}-->
Wartungsaufgaben je Drucker, fällig nach Druckstunden, verdrucktem Filament (kg), Anzahl Drucke und/oder Tagen, je nachdem, was zuerst erreicht ist. Die Zähler führt die App selbst.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-maintenance.jpg" alt="Bildschirmfoto (PC): Wartung je Drucker mit Vorschlägen"><figcaption><span class="chip">PC</span>Wartung je Drucker mit Vorschlägen</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-maintenance.jpg" alt="Bildschirmfoto (Handy): Wartung"><figcaption><span class="chip m">Handy</span>Wartung</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

- Oben zwischen den Druckern umschalten; eine rote Zahl („2 fällig“) zeigt, wo etwas fällig ist.
- **Vorschläge** je Modell, z. B. „Bauplatte reinigen (Spüli, warmes Wasser)“ alle 14 Tage oder 60 Drucke, „Führungen reinigen und schmieren“ alle 200 Druckstunden und „Z-Spindeln reinigen und fetten“. Das sind Richtwerte; im Handbuch des Druckers prüfen.
- Weitere Vorschläge zählen nach Menge: „Extruder-Zahnräder reinigen“ alle 10 kg und bei Bambu „Filament-Schneidmesser prüfen“ alle 2000 Drucke.
- Aufgaben zu Abfallschacht, Trockenmittel und PTFE-Schläuchen schlägt die App nur für Drucker mit Mehrfarb-Einheit vor (Bambu und Creality K2). Ist ein Drucker noch nicht eingerichtet, rät sie kein Modell.
- **✓ Erledigt** mit optionaler Notiz (z. B. „Schienen gesäubert, neu gefettet“) und **Kosten** (Ersatzteil, Fett). Das Protokoll zeigt, wann was gemacht wurde; die Kosten zählen bei den Kosten je Drucker mit.
- **Druckermeldungen:** Meldet ein Bambu-Drucker etwas Wartungsartiges (schmieren, Düse verstopft, Riemen, Schneidmesser, Filter, Trockenmittel), wird die passende Aufgabe sofort fällig und zeigt den Text des Druckers.
- Fällige Aufgaben kommen als Benachrichtigung aufs Handy.

### Anleitungen, Ersatzteile, Fehlerhilfe

- **Anleitungen zur Wartung:** je Aufgabe ein Link (Hersteller-Wiki, Video); ohne eigenen Link eine Suche in der Hilfe des Herstellers (Bambu-Wiki, Prusa, Creality, Voron).
- **Ersatzteile zur Wartung:** der Aufgabe ein Teil aus *Lager › Kleinteile* zuordnen, Bestand sehen, beim Erledigen abbuchen. Fehlt es, setzt du es mit einem Tipp auf den Einkaufszettel.
- **Hilfe zu Druckerfehlern** (ab Werk an, abschaltbar): Bei einer Bambu-Fehlermeldung (HMS, der Fehlercode des Druckers) steht in der Ansicht der Mehrfarb-Einheit (<i>AMS</i>) auf der Druckerseite, im Verlauf des Drucks und in der Benachrichtigung ein Link zur Lösung. Er führt über <i>e.bambulab.com</i> zur Seite im Bambu-Wiki, ohne eigene Seite zur Übersicht. Im Link steht nur der Fehlercode.

### Reparaturen

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-repairs.jpg" alt="Bildschirmfoto (PC): Reparaturen mit Ticket beim Hersteller"><figcaption><span class="chip">PC</span>Reparaturen mit Ticket beim Hersteller</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-repairs.jpg" alt="Bildschirmfoto (Handy): Reparaturen"><figcaption><span class="chip m">Handy</span>Reparaturen</figcaption></figure>

<!--{/div}-->

- *Wartung &amp; Reparaturen › Reparaturen* oder **Defekt melden** an Drucker und AMS: Gerät, Fehler und Beschreibung eintragen. Der Vorgang läuft von „Defekt gemeldet“ über „In Prüfung“ und „Wartet auf Ersatzteil“ und „In Reparatur“ bis „Wieder OK“, mit Notizen und Verlauf je Gerät.
- **Ticket beim Hersteller:** Ticketnummer (z. B. vom Bambu-Support) und Link zum Ticket eintragen; Liste und Vorgang zeigen „Ticket …“ und „Ticket öffnen“. Die Suche oben findet Gerät, Fehler, Beschreibung und Ticketnummer.
- **Ersatzteile** im Vorgang eintragen. Sie landen unter *Unterwegs* und zählen nach dem Buchen als Kosten beim Drucker. **Garantiefall?** (noch unklar, ja, nein): Die App schlägt die Antwort aus dem Kaufbeleg vor; ohne Garantie bucht die App weitere Kosten beim Abschluss auf den Drucker.
- Ein defekter Drucker wird in der Warteschlange nicht vorgeschlagen und im Werkstatt-Tablet markiert.

### Kaufbelege

- Funktion „Kaufbelege“ (Standard an): In der Druckerkarte unter *Einstellungen › Drucker &amp; AMS* (mit anderen Druckern als Bambu: *Drucker &amp; Mehrfarb-Einheiten*) und bei den AMS-Einheiten trägst du den Beleg mit **Kaufbeleg eintragen** (später **… bearbeiten**, nur Admin) ein, im AMS-Formular mit **Kaufbeleg (Datum, Händler, …)**: Händler, Kaufdatum, Belegnummer, Gesamtbetrag, Garantie in Monaten (Vorgabe 24) und die Datei als PDF, Foto oder E-Rechnung. Angezeigt wird „Garantie bis …“, nach Ablauf in Rot „Garantie abgelaufen am …“.
- **Ein Beleg für mehrere Geräte:** Kam das AMS mit dem Drucker, gehören beide zum selben Beleg, je Gerät mit eigenem Betrag oder „im Lieferumfang (0 €)“. Beim zweiten Gerät wählst du oben unter „Beleg“ den vorhandenen Beleg.
- **Positionen:** Beim Hochladen liest die App den Beleg aus (E-Rechnungen genau, PDF-Text und Fotos als Vorschlag, gelb markiert, bitte prüfen) und bietet die Positionen an. Reichen die festen Regeln nicht und nutzt du eine KI außerhalb des Heimnetzes, geht der Beleg standardmäßig geschwärzt und ohne Foto hinaus (Kapitel 22). Je Gerät wählst du die passende Position; unter den Geräten steht, was zugeordnet ist und was übrig bleibt.
- **Bearbeiten:** Händler, Datum, Beträge und Geräte lassen sich jederzeit ändern, ohne die Datei neu hochzuladen; „Positionen aus der Datei lesen“ liest einen gespeicherten Beleg noch einmal aus.
- Der Betrag des Druckers ist sein Kaufpreis in der Kostenrechnung, der Betrag eines AMS steht bei *Auswertung › Kosten je Drucker* beim zugehörigen Drucker. Belege eintragen dürfen nur Admins; „Nur ansehen“ sieht nur die Garantie.

<!--{/section}-->

<!--{section .kap #k18}-->

<!--{div .keep}-->

## 18. Etiketten, QR-Deckel, Fachschilder und NFC

<!--{.lead}-->
Rollen und Fächer bekommen Codes zum Selberdrucken. Ein Scan mit dem Handy (⌖ oben rechts oder die normale Kamera) öffnet sofort die richtige Rolle oder das richtige Fach. Du erzeugst sie unter <span class="ui">Lager › Werkzeuge ▾ › QR-Codes</span> als 3MF für Bambu Studio.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-qr-codes.jpg" alt="Bildschirmfoto (PC): QR-Codes drucken: Rollen-Deckel"><figcaption><span class="chip">PC</span>QR-Codes drucken: Rollen-Deckel</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-qr-shelf.jpg" alt="Bildschirmfoto (Handy): Fächer: Regal-Klemme fürs Filament-Regal wählen"><figcaption><span class="chip m">Handy</span>Fächer: Regal-Klemme fürs Filament-Regal wählen</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Drucken:** Code-Seite liegt auf dem Bett, Filament 1 = Weiß (Körper), Filament 2 = Schwarz (Code und Nummer). Bis 16 Deckel pro Platte. Hakst du die Option *„Mit Aussparung für NFC-Aufkleber“* an, bekommst du auf der Rückseite Platz für einen NFC/RFID-Aufkleber: Deckel haben innen eine Fläche für einen Aufkleber mit 25 mm Durchmesser samt 0,5 mm Rand, Fach-Clips hinten eine 0,5 mm tiefe Aussparung. Die Fach-Clips werden dann 30 mm breit und der QR-Code größer.
<!--{/div}-->

### Bambu-Rollen am Chip, andere Chips, Waage

Bambu-Rollen melden ihre Chip-Nummer an den Drucker. Steckt die Rolle laut App im richtigen Fach, verknüpft die App den Chip selbst und legt die Rolle danach automatisch in das Fach, in dem der Drucker sie meldet, auch nach dem Umstecken und an jedem Drucker. Unbekannte Bambu-Rollen lassen sich mit einem Tipp als neue Rolle anlegen. Ist ein Chip noch mit keiner Rolle verknüpft, zeigt die AMS-Ansicht „Bambu-Chip noch keiner Rolle zugeordnet“ mit *Zuordnen*, im Fenster auch *Ist neu: als neue Rolle anlegen*. Auf der Rollenkarte steht danach „Bambu-Chip verknüpft“. Sollen unbekannte Bambu-Rollen von selbst angelegt werden, setzt du unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> den Haken dafür. **OpenPrintTag**-Chips (Prusa) liest das Handy direkt, und auf der Rollenkarte schreibst du mit *Als OpenPrintTag beschreiben* die Daten einer Rolle auf einen Chip (experimentell, gedacht für NFC-V-Chips). **TigerTag** liest nur ein Leser wie ein ESP32. Eine selbstgebaute **Waage** (ESP32, Funktion „Waage (ESP32)“, ab Werk aus) kann Gewicht und Chip-Nummer schicken; die App zieht die Leerspule ab.

### Etiketten, QR-Deckel & Farbmuster

- *Mehr › Etiketten &amp; QR-Deckel* (mit der Funktion NFC-Aufkleber heißt die Kachel *Etiketten, QR-Deckel &amp; NFC*), oben: **QR-Deckel &amp; Fachschilder …**, Deckel fürs Nabenloch (mit Nummer, optional NFC) und Fachschilder für Regal, Panda Station, runde Stange (Stangen-Clip), jede Kante (Klemm-Clip), flach oder auf einem eigenen Clip-Modell als 3MF zum Drucken (dasselbe wie *▣ QR-Codes* im Lager).
- **Deckel drucken:** Anzahl wählen und, wenn du willst, Rollen anhaken, die gleich einen Deckel bekommen. Die NFC-Mulde geht ab einem Nabenloch von 32 mm. Scannen öffnet die Rolle (Wiegen, Anbrechen, Verbraucht, Bearbeiten). Ein freier Deckel fragt, auf welche Rolle er kommt.
- **Gedruckte verwalten …**: falsch gedruckte QR-Deckel oder Fachschilder löschen. Vorher zeigt die App, was verloren geht, auf welcher Rolle ein Deckel steckt (wird abgenommen) oder welchem Lagerort ein Fachschild zugeordnet ist. Sind es die höchsten Deckelnummern, vergibt die nächste Druckplatte sie wieder; Nummern mitten drin bleiben gesperrt, damit kein alter Deckel doppelt existiert.
- Darunter die **Papier-Etiketten**: Rollen, Fächer oder Kleinteile auswählen, Format wählen (Etikettendrucker 62 × 29, 50 × 30, 40 × 30 mm oder A4-Bogen 3 × 8 / 3 × 7) und den **Aufbau**: *Standard* (QR-Code links, vier Zeilen Text), *QR-Code groß* (weniger Text, besser zu scannen) oder *Nur Text* (ohne QR-Code, volle Breite). Die App merkt sich die Wahl. **Etiketten öffnen** zeigt einen Druckbogen. Oben stehen **Drucken** und **Zurück**. Wähle beim Drucken 100 % und Ränder „Keine“, oder speichere die Seite als PDF. Tut sich am Handy beim Antippen nichts, öffne **Teilen** oder das Menü deines Browsers und wähle **Drucken**. Der QR-Code öffnet Rolle, Fach oder Kleinteil. **Als Bild speichern** legt jedes gewählte Etikett (bis zu 12 auf einmal) als PNG mit 300 dpi auf diesem Gerät ab, zum Beispiel für ein Etikettenprogramm. Das Bild entsteht im Browser, nichts geht ins Netz.
- **Farbmuster (3MF)** in der Farbpalette (*Mehr › Sorten &amp; Farben* › *Farbmuster drucken*, dann Farben antippen): ein Plättchen 50 × 26 mm je Farbe mit Hersteller, Material und Farbe, unten vier Stufen 0,4–1,6 mm (wie deckend ist die Farbe?) und ein Loch zum Auffädeln. Jedes Plättchen im Slicer seiner Rolle zuweisen.
- **Mit NFC-Mulde:** Häkchen setzen, das Plättchen wird 78 mm breit und bekommt rechts eine Mulde 26 × 26 × 0,6 mm für einen NFC-/RFID-Aufkleber (NTAG215, 25 mm). Auf dem Plättchen steht die Sortennummer (z. B. *T3*). Den Chip unter *Etiketten, QR-Deckel &amp; NFC › NFC-Aufkleber* mit „Sorte“ und der Nummer beschreiben: Er öffnet die **Sortenseite** mit allen Rollen dieser Sorte, ihren Kalibrierwerten und dem Knopf zum Nachkaufen, auch wenn gerade keine Rolle mehr da ist. Liest du den Aufkleber in der App, öffnet sie die Sorte ebenfalls.

<!--{/section}-->

<!--{section .kap #k18b}-->

<!--{div .keep style="break-before:page"}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### So sehen sie aus

<!--{style="max-width:170mm"}-->
Links die Vorderseite, wie die App sie erzeugt (echte Vorschau), rechts die Rückseite als Skizze. Die gestrichelte Fläche ist die 0,5 mm tiefe Mulde für einen runden NFC-Aufkleber (NTAG213/215, Ø 25 mm), nur wenn beim Erzeugen „Mit Aussparung für NFC-Aufkleber“ angehakt ist.

<!--{div .tags}-->

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/lid.svg" alt="Deckel Vorderseite"><svg viewBox="0 0 140 140" class="sk" role="img" aria-label="Rückseite Deckel mit NFC-Mulde">
  <circle cx="70" cy="70" r="62" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <path d="M122.9 73.7 A53 53 0 0 1 110.0 104.8" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M104.8 110.0 A53 53 0 0 1 73.7 122.9" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M66.3 122.9 A53 53 0 0 1 35.2 110.0" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M30.0 104.8 A53 53 0 0 1 17.1 73.7" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M17.1 66.3 A53 53 0 0 1 30.0 35.2" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M35.2 30.0 A53 53 0 0 1 66.3 17.1" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M73.7 17.1 A53 53 0 0 1 104.8 30.0" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M110.0 35.2 A53 53 0 0 1 122.9 66.3" stroke="var(--sk3)" stroke-width="6" fill="none" stroke-linecap="round"/>
  <circle cx="70" cy="70" r="46" fill="var(--sk2)" stroke="var(--sk3)" stroke-width=".8"/>
  <circle cx="70" cy="70" r="26" fill="#fff" stroke="var(--sk3)" stroke-width=".8"/>
  <circle cx="70" cy="70" r="24" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="70" y="67" text-anchor="middle" font-size="9" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="70" y="78" text-anchor="middle" font-size="7" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>QR-Deckel</b><span>Wird bündig ins Nabenloch der Spule gesteckt (Standard Ø 55 mm, 8 Rastfinger; wählbar auch Ø 63 für Sunlu 3 kg, Ø 52 (z. B. Atomic, Essentium), Ø 32 für 5-kg-Spulen oder ein eigenes Maß), steht nicht über und kann im AMS bleiben. Jeder Deckel hat eine Nummer (bei Löchern unter 45 mm nicht aufgedruckt) und wandert beim Leerwerden auf die nächste Rolle (scannen, neu zuordnen). Hitzefeste Deckel ab Nr. 901 für ASA/PC-Rollen, die heiß getrocknet werden. Setz dafür im Fenster <i>QR-Codes</i> den Haken <i>Hitzefest</i> und drucke den Deckel in ASA oder PC. Welche Materialien du heiß trocknest, steht unter <i>Einstellungen › Preise für die Berechnung › Trocknen</i>. Ordnest du einer solchen Rolle einen normalen Deckel zu, fragt die App nach.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-rack.svg" alt="Regal-Klemme Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="104" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <rect x="30" y="86" width="22" height="14" rx="2" fill="var(--sk2)" stroke="var(--sk3)" stroke-width=".8"/><text x="41" y="110" text-anchor="middle" font-size="6.5" fill="var(--muted)">Klemme</text>
  <circle cx="64" cy="52" r="19" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="64" y="50" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="64" y="60" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Regal-Klemme (Nummern wie 1-01)</b><span>Für das „Filament Rack System“ von MakerWorld (Abschnitt „Am Filament-Regal“): Schild und Klemme sind ein Teil. Die Klemme wird von vorne über die Strebe geschoben und rastet auf beiden Seiten ein. Mit NFC sitzt die Mulde über der Klemme.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-panda.svg" alt="Panda-Clip Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="112" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <rect x="27" y="12" width="56" height="12" rx="2" fill="var(--sk2)" stroke="var(--sk3)" stroke-width=".8"/><text x="55" y="21" text-anchor="middle" font-size="6.5" fill="var(--muted)">Klemm-Backen</text>
  <circle cx="55" cy="62" r="24" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="55" y="60" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="55" y="70" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Panda Station (P-1, P-2 …)</b><span>Klemm-Clip für den waagerechten Griff vor jedem Fach der Panda Station: von vorne aufschieben, eine kleine Rastnase hält ihn. Mit NFC liegt die Mulde unter den Klemm-Backen.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-kallax.svg" alt="Kallax-Schild Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="104" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <circle cx="55" cy="52" r="24" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="55" y="50" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="55" y="60" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Flach (K-1, K-2 …)</b><span>Flaches Schild, 30 mm breit, mit doppelseitigem Klebeband, zwei Schraublöchern (Streifen unten) oder Magneten (Mulden hinten, Ø 6–12 mm) befestigen. Passt an jedes Regal ohne Streben (z. B. IKEA Kallax, Metallregal). Mit NFC: Mulde mittig, Klebeband rundherum (Magnete und NFC zusammen gehen nicht).</span></div>

<!--{/div}-->

<!--{/div}-->

<!--{div .cols style="margin-top:4mm"}-->

<!--{div}-->

### Fächer einem Lagerort zuordnen

Der Buchstabe sagt, wo es hängt: Zahlen = Filament-Regal, **P-** = Panda Station, **S-** = Stangen-Clip, **C-** = Klemm-Clip, **K-** = flaches Schild, **E-** = eigener Clip. Unter <span class="ui">Einstellungen › Lager › Lagerorte › ✎</span> ordnest du jedem Lagerort seine Fachschilder zu (z. B. „Kallax oben links“ = K-2). Im Feld „QR-Etiketten“ tippst du vorhandene Schilder an oder gibst sie ein; ein Schild gehört immer zu genau einem Ort. Scannen (⌖) macht ein Foto, weil ein Live-Bild im Browser nur über HTTPS geht, und öffnet dann das Lager gefiltert auf dieses Fach; bei der **Inventur** scannst du zuerst das Fach, dann die Rollen.

**Viele Fächer auf einmal anlegen:** Im Reiter „Fächer“ trägst du unter *Reihen von–bis* und *Fach von–bis* z. B. 1-01 bis 1-21 ein. Bei **Fächer gleich anlegen in** wählst du das Lager oder Regal. Mit dem Laden der 3MF entsteht je Code ein Unterort „&lt;Lager&gt; Fach &lt;Code&gt;“ (1 Platz im Oberort), schon dem Schild zugeordnet. Schon zugeordnete Schilder bleiben unverändert, ein vorhandener Ort mit gleichem Namen wird wiederverwendet. Höchstens 200 Codes auf einmal.

**RFID zuordnen:** Danach bietet die App **Jetzt RFID zuordnen** an (Funktion „NFC-Aufkleber“ und ein Handy mit NFC nötig). Du hältst das Handy der Reihe nach an den Chip jedes Fachs. Ein Chip, den du in dieser Runde schon benutzt hast, wird abgelehnt. Das ist noch nicht mit einem echten NFC-Handy geprüft.

<!--{/div}-->

<!--{div}-->

### NFC statt QR

- Auf den Aufkleber kommt derselbe Link wie im QR-Code. <span class="ui">Mehr › Etiketten, QR-Deckel &amp; NFC › NFC-Aufkleber</span>: Art wählen (Deckel, Fach oder Sorte) und die Nummer eingeben. Beim Antippen des Feldes schlägt die App deine vorhandenen Nummern vor und zeigt darunter, was dazugehört.
- **Android mit Chrome über HTTPS:** „Auf Aufkleber schreiben“ und den Aufkleber ans Handy halten, fertig. **iPhone** (oder ohne HTTPS): Link kopieren und mit der App **„NFC Tools“** schreiben (Schreiben › URL). Den Aufkleber nicht sperren.
- Hältst du das Handy an Deckel oder Fach, öffnet sich die Rolle oder das Fach, auf Android und iPhone, ohne extra App. Die Links funktionieren wie die QR-Codes nur im Heimnetz.
- Den Link findest du auch auf der Rollenkarte unter *NFC*. Hat die Rolle einen Deckel, gehört der Link zum Deckel und bleibt gültig, wenn der Deckel auf eine andere Rolle kommt.
- Fremde Chips, etwa der Bambu-Chip in der Rolle, tragen keinen Link. Die liest die Waage oder auf Android über HTTPS der Funkwellen-Knopf oben in der Titelleiste. Die App fragt dann einmal, zu welcher Rolle der Chip gehört. Liste und Löschen: <span class="ui">Mehr › Etiketten, QR-Deckel &amp; NFC › NFC-Aufkleber</span>, Abschnitt *Zugeordnete Chips*.
- Normale Aufkleber vertragen kein Trocknen über ~70 °C; für hitzefeste Deckel hitzefeste Tags nehmen.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k18c}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Am Filament-Regal: so sitzt die Klemme

<!--{style="max-width:170mm"}-->
Die Regal-Klemmen sind für das Regal-System **„Filament Rack System – Spool &amp; Filament Holder“** von MakerWorld gemacht: Ebenen aus PETG, die sich übereinander stapeln, je Ebene ein Filament-Karton oder eine Rolle. Die Druckdatei gibt es kostenlos hier:

<!--{.link}-->
[makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841](https://makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841)

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Anbringen

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. In der App unter <span class="ui">Lager › Werkzeuge ▾ › QR-Codes › Fächer › Filament-Regal</span> die Klemme wählen, **Klemme (1 Strebe)** oder **Klemme (2 Streben, Regale nebeneinander)**, die Fachnummern eintragen (z. B. 1-01 bis 1-08) und die 3MF drucken: ohne Stützen, Schild nach unten, zweifarbig.
1. Die Klemme von vorne über die Strebe des Fachs schieben, bis sie einrastet: An beiden Innenwänden sitzt eine Rastnase, die in die Strebe greift. Fertig, das Schild sitzt fest.

<!--{div .tip tight}-->
**Erst Testgrößen drucken, ohne QR-Code:** Drucker und Filament fallen etwas verschieden aus. Der **Testdruck ohne QR-Code** ist nur zum Anpassen der Passung da: Er spart Material und den Farbwechsel, weil er einfarbig und glatt bleibt (ohne QR-Code, Schrift und Fachnummern; Fächer musst du dafür nicht eintragen). Hake ihn unter der Klemmen-Auswahl an: Die App erzeugt die gewählte Klemme in drei Größen, **A** eng (Standard), **B** mittel, **C** locker, erkennbar an 1, 2 oder 3 Punkten oben auf der Wand (Punkt 1/2/3 = A/B/C). Probiere, ob die Klemme stramm sitzt und sich trotzdem von Hand abziehen lässt; die Testteile brauchst du danach nicht mehr. Die echten Regal-Klemmen druckt die App immer in Größe A. Für die Klemme über zwei Streben eignet sich PETG, weil es etwas nachgibt.
<!--{/div}-->

**Eine Strebe, links oder rechts:** Bei „Klemme (1 Strebe)“ wählst du, an welche Strebe das Schild kommt (Vorgabe: rechts). Die Klemme für links ist gespiegelt, praktisch, wenn rechts direkt ein Schrank oder das nächste Regal steht; Code und Nummer bleiben lesbar.

**Innen bündig oder mittig:** „Innen bündig“ (Vorgabe) schließt das Schild innen mit der Klemme ab, ins Fach ragen 1,5 mm und über die Strebe hinaus 10,5 mm (mit NFC 20,5 mm). „Mittig“ setzt das Schild genau vor die Strebe, es steht dann auf beiden Seiten 6 mm über (mit NFC 11 mm). **Zwei Streben:** Stehen zwei Regale nebeneinander, greift die Klemme über beide Streben, das Schild sitzt mittig davor und steht je 2 mm über (mit NFC 7 mm). Die Vorschau zeigt die Strebe orange gestrichelt; Dateiname und Titel der 3MF nennen Seite und Lage. Die Auswahl merkt sich das Gerät.

<!--{/div}-->

<!--{div}-->

### Nummern und Lagerorte

Bewährt hat sich **Ebene-Fach**: 1-01 = erste Ebene, erstes Fach. Unter <span class="ui">Einstellungen › Lager › Lagerorte</span> ordnest du jedem Lagerort seine Schilder zu (z. B. „Regal A“ = 1-01 bis 1-08). Scannen öffnet das Lager gefiltert auf dieses Fach, bei der Inventur scannst du erst das Schild, dann die Kartons.

<!--{div .tip tight}-->
**Andere Regale:** Für Regale ohne diese Streben gibt es den **Klemm-Clip** (C-1) für jede Kante, Dicke der Kante (0,8–25 mm) und Tiefe der Backen einstellen, das Schild hängt unter der Kante, und das flache Schild zum Kleben, Schrauben oder mit Magneten; für die Panda Station einen eigenen Clip. Passt nichts davon: **Eigener Clip** (E-1): eigenes Halter-Modell (STL, 3MF, OBJ) hochladen, die App sucht die ebenen Flächen und setzt QR-Code und Fachnummer als 0,6 mm tiefe Farbeinlage auf die gewählte. **Die Fläche muss eben sein und mindestens etwa 17 × 17 mm groß** (nur Code) oder etwa 25 × 25 mm (mit Fachnummer); die genauen Werte zeigt die App, sie hängen von der Länge der Adresse ab.
<!--{/div}-->

<!--{div .tip style="margin-bottom:0" tight}-->
**Regale mit runden Stangen (Stangen-Clip, S-1, S-2 …):** Rohr- oder Futterregale bekommen unter <span class="ui">Lager › Werkzeuge ▾ › QR-Codes › Fächer</span> den Reiter **Runde Stange**: ein C-förmiger Bügel hinter dem Schild, der von vorne auf die waagerechte Stange geklipst wird. Den **Durchmesser** der Stange (4–40 mm, Vorgabe 12) misst du mit dem Messschieber; dazu wählst du die **Passung** A eng (Standard), B mittel oder C locker. Mit NFC liegt die Mulde unter dem Bügel. Drucke zuerst den **Testdruck ohne QR-Code** (nur zum Anpassen, spart Material und Farbwechsel; 1, 2 oder 3 Punkte hinten unten links am Schild = A, B, C), wähle die Größe, die am besten sitzt, und stelle diese Passung dann für die echten Schilder ein. Sie bekommen dieselbe Größe. **Noch nicht an einem echten Regal erprobt:** Rückmeldungen über *Hilfe › Fehler melden* helfen.
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k19}-->

<!--{div .keep}-->

## 19. Strom und Kosten

<!--{.lead}-->
Die Druckkosten bestehen aus Filament, Strom, Verschleiß, Verbrauchsmaterial und Kleinteilen, auf Wunsch mit Fehldruck-Aufschlag. Mit Steckdosen, die Strom messen, rechnet die App mit echten Werten, je Druck, je Trocknen und je Drucker. Steckdosen ohne Messung kann sie schalten.

<!--{div .pair style="grid-template-columns:96mm 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-set-power.jpg" alt="Bildschirmfoto (PC): Einstellungen › Strom &amp; Steckdosen" style="max-height:128mm"><figcaption><span class="chip">PC</span>Einstellungen › Strom &amp; Steckdosen</figcaption></figure>

<!--{div}-->

<!--{style="margin-top:0"}-->
### Welche Steckdosen gehen?

- **Shelly** (Plug S, Plus, Pro, Leisten; Gen2 oder neuer), ändert sich die IP, findet die App die Leiste an ihrer MAC-Adresse wieder.
- **Tasmota** (z. B. Nous A1T, Athom).
- **FRITZ!DECT 200/210** an der FRITZ!Box.
- **Home Assistant**: jede Steckdose, die HA kennt (Zigbee, Tapo/Kasa, Eve, myStrom …), egal von welchem Hersteller.

⚠ Tasmota, FRITZ!DECT und Home Assistant als Steckdose: Nicht an echtem Gerät geprüft.

Den Zugangsschlüssel für Home Assistant erzeugst du dort unter *Profil › Sicherheit*. **Aus Home Assistant wählen** listet alle Sensoren mit Leistung in W und ordnet Energie und Schalter über den Namen zu. Nach dem Speichern holt **↻ Dosen abfragen** die Werte, jede Dose zeigt ihre Leistung, eine ausgeschaltete steht als „aus“ in der Liste. Meldet die App nach einem Tausch gegen ein Modell ohne Messung eine fehlende Messung, entfernst du den Eintrag, speicherst, trägst ihn neu ein und speicherst wieder. Eine Shelly-Leiste merkt sich die App an ihrer MAC-Adresse (steht in der Liste). Antwortet sie nicht, sucht die App alle 10 Minuten im Heimnetz, übernimmt die neue IP samt Zuordnung und Verlauf und meldet „Steckdosenleiste hat eine neue IP“. Trotzdem ist eine feste IP in der FritzBox besser.

<!--{/div}-->

<!--{/div}-->

Verlangt eine Shelly ein Passwort, schalte die Anmeldung am Gerät aus oder binde sie über Home Assistant ein. Alte Stromdaten aus der Shelly Cloud holst du einmalig unter *Einstellungen › Strom &amp; Steckdosen* nach. Server und Schlüssel für die Shelly Cloud (den Online-Dienst von Shelly) stehen in der Shelly-App unter *Benutzereinstellungen › Cloud-Autorisierungsschlüssel*. Tippe erst auf *Testen*, dann auf *Importieren*. Die App übernimmt nur Werte aus der Zeit, bevor sie selbst gemessen hat. Shelly beschreibt diese Schnittstelle kaum; zeigt *Testen* keine Werte, lies die Meldung dazu.

Shelly, Tasmota und Home Assistant gehen auch ohne Strommessung. Statt Watt steht dann „misst nicht“.

Je Dose wählst du, was dran hängt: Drucker, AMS, Filamenttrockner (mit dieser Funktion) oder ein anderes Gerät. Wie du die Dosen einträgst: Heft „Installation und Einrichtung“, Kapitel 16.

<!--{div .tip style="margin-bottom:0" tight}-->
**AMS-Dose unbekannt?** Trockne immer nur eine Einheit gleichzeitig: Nach 1–2 Minuten erkennt die App die Dose, deren Leistung steigt, merkt sie sich und meldet „Steckdose erkannt“. Zugeordnete Dosen stellt sie dabei nie um. Dosen mit anderen Geräten (z. B. Ladegerät) und freie Dosen stellst du auf „Anderes Gerät“, dann zieht die App sie nie in Betracht.
<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Strompreis nach Zeit

Ab Werk gilt ein Preis. Unter *Einstellungen › Preise für die Berechnung* wählst du *Nach Uhrzeit* oder *Aus Home Assistant*. Ein Zeitfenster darf über Mitternacht gehen und gehört zu dem Tag, an dem es beginnt. Außerhalb der Zeitfenster gilt der Strompreis. Der Sensor misst in €/kWh oder ct/kWh. Antwortet er länger als zwei Stunden nicht, rechnet die App mit dem Strompreis. *Schnell rechnen* und Angebot nehmen immer den Strompreis, weil die Druckzeit noch nicht feststeht. Gebuchte Drucke ändern sich nicht. ⚠ Nicht mit einem echten Preis-Sensor geprüft. Den Strompreis und den Schalter „Drucker aus- und einschalten“ findest du auch unter *Einstellungen › Strom & Steckdosen*.

### Was du davon hast

- Jeder Druck bekommt die gemessenen kWh, wenn die App ihn von Anfang an mitbekommt; die Drucker-Ansicht zeigt die Watt, die Meldung „Druck fertig“ z. B. „⚡ 0,41 kWh · Ø 181 W“, und der Wert steht beim Druck unter *Druck erfassen*. Erfasst du so einen Druck, rechnet die App Strom als gemessene kWh × Strompreis (im Formular „… kWh gemessen“). Beim Trocknen zeigt die Seite *AMS* die Watt, und „Trocknen fertig“ nennt Dauer und kWh.
- Die Seite **Strom** zeigt je Dose den Zählerstand seit dem Anschließen und die aktuellen Watt. Für alle zusammen zeigt sie den Verbrauch je Tag (7, 30 oder 90 Tage) und je Monat, getrennt nach Drucken, Leerlauf und Trocknen. Du findest sie unter <span class="ui">Mehr › Auswertung › Strom</span>. Die App schreibt stündlich mit, der Verlauf beginnt mit dem Einrichten. Kosten sind kWh × Strompreis aus <span class="ui">Einstellungen › Preise für die Berechnung</span>.
- **Ohne Messung:** Die App schaltet die Dose beim Leerlauf, mit dem Telegram-Knopf, dem Notfall-Knopf, dem Rauchmelder und dem Trockner und zeigt „misst nicht“. Watt, Verlauf, Strom je Druck, Strom beim Trocknen und das Erkennen der AMS-Dose fallen weg.
- **Ohne Steckdosen oder ohne Messung:** Strom = Druckzeit × Watt-Angabe des Druckers × Strompreis (Kosten je Projekt und Drucker: Kapitel 15). Verschleiß = Anschaffungspreis ÷ Lebensdauer in Stunden (je Drucker einstellbar).

<!--{/div}-->

<!--{div}-->

### Leerlauf und PV

Optional ein Hinweis nach 30 min ohne Druck mit Knopf „Drucker ausschalten“, oder automatisch aus nach 60 min. Nie, solange der Drucker druckt, ein AMS trocknet oder ein Heizer heiß ist. Heiß heißt: Düse, Bett oder ein anderer Heizer über 50 °C. Das AMS trocknet mit dem Strom des Druckers, deshalb bleibt dieser dabei an. In der Telegram-Meldung stehen die Knöpfe *ausschalten* und *wieder einschalten*. Du stellst alles unter <span class="ui">Einstellungen › Strom &amp; Steckdosen</span> im Abschnitt *Leerlauf* ein. Schalten können Shelly, Tasmota, FRITZ!DECT und Home Assistant (mit Schalter). Von selbst schaltet die App nur aus, wenn der Drucker gerade seinen Zustand und alle Temperaturen meldet. PrusaLink-Drucker und Drucker ohne Druckbett schaltet sie deshalb nie von selbst ab. Lässt sich die Dose nicht schalten, versucht es die App alle 5 Minuten wieder und meldet es beim zweiten Fehlschlag. Trag die Adresse von Home Assistant ohne Benutzer und Passwort ein. Sie muss direkt antworten, Weiterleitungen folgt die App nicht. ⚠ Automatisches Ausschalten nach Leerlauf: Nicht an echtem Gerät geprüft.

**Tasmota mit mehreren Relais:** Jedes Relais steht einzeln zur Wahl. Wählst du keines, schaltet die App Relais 1. Hat das Gerät nur einen Zähler, misst die App nur bei Relais 1.

**Steckdose aus Home Assistant statt IP-Adresse:** Unter *Zugänge* Adresse und Zugangsschlüssel eintragen (Add-on: leer lassen), *Aus Home Assistant wählen*, bei Dosen ohne Messung den Abschnitt *Nur schalten, ohne Messung* öffnen und suchen, anhaken, *Übernehmen*, *Speichern*, dann *Drucker* zuordnen. Schalten ohne Messung lief bisher nur mit nachgebauten Steckdosen. Eine Steckdose gehört fest zu einem Drucker. Antwortet sie gerade nicht, steht sie trotzdem in der Liste, und *Speichern* behält die Zuordnung. Weiß die App nach einem Update nicht sicher, welcher gemeint war, schaltet sie nicht (außer beim Notfall-Knopf und beim Rauchmelder) und fragt unter *Einstellungen › Strom &amp; Steckdosen*.

Mit Home Assistant liest die App auch den Netzbezug einer **PV-Anlage**: Kommt der Strom gerade vom Dach, zählt nur die entgangene Einspeisevergütung. So richtest du es ein: Schalte unter <span class="ui">Einstellungen › Funktionen</span> die *PV-Anlage* ein. Setz dann unter <span class="ui">Einstellungen › PV-Anlage</span> den Haken *Ich habe eine PV-Anlage* und trag die Einspeisevergütung in €/kWh, die Adresse von Home Assistant, einen langlebigen Zugangsschlüssel (in HA unter *Profil › Sicherheit › Token erstellen*) und den Sensor für den Netzbezug in Watt ein, zum Beispiel `sensor.netzbezug`. Als Add-on lässt du Adresse und Schlüssel leer. Der Sensor muss positiv sein, solange Strom aus dem Netz kommt; ist er dann negativ, setz *Vorzeichen umdrehen*. *Testen* zeigt, ob es klappt. Die App fragt alle 15 Sekunden. Beispiel: Zieht das Haus 100 W aus dem Netz, während Drucker und AMS 300 W brauchen, rechnet die App ein Drittel zum Netzpreis. Das gilt für die Druckkosten und die Seite *Strom*. Ohne aktuellen Messwert rechnet sie alles zum Netzpreis. Frühere Drucke ändert sie nicht.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k20}-->

<!--{div .keep}-->

## 20. Mehr: alle weiteren Seiten

<!--{.lead}-->
Oben auf *Mehr* stehen vier feste Knöpfe: Einstellungen, Status & Updates, Hilfe und Problem melden. Darunter liegen Kacheln in Gruppen; jede öffnet eine Seite mit Reitern oben. Abgeschaltete Funktionen tauchen nicht auf. Ist ein Reiter unten ausgeschaltet (z. B. Einkauf), erscheint seine Seite hier als Kachel. Ein Suchfeld findet alle Seiten, auch unter ihren alten Namen. Am PC stehen dieselben Kacheln im Menü links (Bild in Kapitel 1). Bereiche, die du aus deiner Leiste genommen hast, stehen oben unter <i>Nicht in der Leiste</i>; ganz unten unter <i>Konto</i> meldest du dich ab.

<!--{/div}-->

<table class="t">
    <tr><th style="width:42mm">Kachel</th><th>Kurz erklärt</th></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Oben, immer da</b></td></tr>
    <tr><td>Einstellungen</td><td>Kapitel 21.</td></tr>
    <tr><td>Status &amp; Updates</td><td>Laufen alle Dienste, Speicher je Laufwerk, Virenscanner und Updates. Mit Admin-Recht auch der Reiter <i>Protokoll</i> mit Fehlern und Änderungen.</td></tr>
    <tr><td>Hilfe</td><td>Suche, häufige Fragen und <i>Tour starten</i>.</td></tr>
    <tr><td>Problem melden</td><td>Fertiger Text für eine Meldung (Kapitel 21).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Heute</b></td></tr>
    <tr><td>Wartet auf dich</td><td>Alles, was gerade etwas von dir braucht (Kapitel 1).</td></tr>
    <tr><td>Startübersicht</td><td>Dashboard mit wählbaren Kacheln (Kapitel 1).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Drucken</b></td></tr>
    <tr><td>Druckwünsche, Gäste</td><td>Zwei Kacheln: Wünsche bearbeiten; Gäste einladen und verwalten (Kapitel 14). Die Kachel <i>Gäste</i> sieht nur ein Admin.</td></tr>
    <tr><td>Tafel &amp; Kalender (ohne „Ich verkaufe“: Projekte: Tafel &amp; Kalender)</td><td>Projekte durch ihre Stufen schieben, Liefertermine (Kapitel 16).</td></tr>
    <tr><td>Wartung &amp; Reparaturen</td><td>Intervalle, Protokoll, defekte Geräte und Ersatzteile (Kapitel 17).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Lager</b></td></tr>
    <tr><td>Sorten &amp; Farben</td><td>Reiter <i>Farben</i> (alle vorrätigen Farben mit Suche und <i>Farbe</i>-Wähler für die ähnlichsten Farben, umbenennen, Farbmuster drucken), <i>Kalibrierung</i> (K-Wert, Flow je Düse), <i>Filamentprofile</i> (was gegenüber dem Vergleichsprofil geändert ist).</td></tr>
    <tr><td>Etiketten &amp; QR-Deckel</td><td>Papier-Etiketten, QR-Deckel und Fachschilder (3MF), gedruckte verwalten und löschen, mit der Funktion NFC-Aufkleber auch NFC lesen und beschreiben (Kapitel 18).</td></tr>
    <tr><td>Inventur &amp; Luftfeuchte</td><td>Fachschild scannen, Rollen abhaken, Fehlbestand umbuchen; Hygrometer über Home Assistant.</td></tr>
    <tr><td>Lager-Werkzeuge</td><td>Reste, Farbe suchen, Sorten vergleichen, Aufräumen, Preise, verliehene Rollen, Material-Ratgeber.</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Geld</b></td></tr>
    <tr><td>Preis ausrechnen</td><td><i>Schnell rechnen</i> (was kostet ein Druck), <i>Für ein Projekt (Angebot)</i> und die Liste der Projekte (Kapitel 15).</td></tr>
    <tr><td>Rechnungen &amp; Mahnungen, Kunden</td><td>Nur bei „Ich verkaufe“: Rechnungsausgangsbuch, Zahlungen, Storno, Gutschrift, E-Rechnung, Mahnungen, Kundenkarten (Kapitel 16).</td></tr>
    <tr><td>Unkostenbeiträge</td><td>Du notierst, was Freunde dir zu einem Projekt geben; die Jahressumme siehst nur du (ab Werk aus, Kapitel 15).</td></tr>
    <tr><td>Auswertung</td><td>Reiter <i>Ausgaben &amp; Verbrauch</i>, <i>Druckstatistik</i>, <i>Ausgaben</i> (alle drei mit gemeinsamer Zeitraum-Auswahl), <i>Strom</i>, <i>Jahresrückblick</i>, <i>Monatsrückblick</i>, <i>Abzeichen</i> (Kapitel 15 und 19).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Bildschirme</b></td></tr>
    <tr><td>Werkstatt-Tablet</td><td>Große Ansicht für die Wand: Drucker, AMS, nächste Drucke, Zettel (Funktion, ab Werk aus).</td></tr>
    <tr><td>Wandanzeige</td><td>Alle Drucker groß und nur zum Lesen: Stand, Restzeit, Kamerabild (Funktion, ab Werk aus, noch nicht an einem echten Drucker geprüft).</td></tr>
    <tr><td>Schmales Fenster</td><td>Kleines Fenster neben dem Slicer mit Rollen, Rest, Lagerort und Druckwerten zum Kopieren. Es bucht nichts. Ab Werk aus (<i>Einstellungen › Funktionen</i>), auch im Lager unter <i>Werkzeuge ▾</i>.</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Selten gebraucht</b></td></tr>
    <tr><td>Daten übernehmen</td><td>Von Spoolman, Excel, Bambu Handy oder Zettel, Schritt für Schritt.</td></tr>
    <tr><td>Handbuch &amp; PDFs</td><td>Schnellstart, „Layerholm vorgestellt“, „Installation und Einrichtung“ und dieses Handbuch als PDF, zum Speichern, Drucken oder Weitergeben.</td></tr>
    <tr><td>Maßstab</td><td>Prozent für den Slicer aus Ist- und Soll-Maß oder aus einem Maßstab 1:x (Kapitel 15).</td></tr>
    <tr><td>Waage selbst bauen</td><td>Bauanleitung, Stückliste, Druckteile und Firmware (Kapitel 26).</td></tr>
    <tr><td>Papierkorb</td><td>Gelöschtes bleibt 30 Tage und lässt sich zurückholen; direkt nach dem Löschen gibt es kurz <i>Rückgängig</i>.</td></tr>
  </table>

### Daten übernehmen

*Mehr › Selten gebraucht › Daten übernehmen*: Woher kommst du? **Spoolman**, **Excel- oder Google-Tabelle**, **Bambu Handy / Bambu-Cloud**, **Zettel, Kopf oder gar nichts** oder **Andere App (CSV-Export)**. Danach zeigt der Assistent die passenden Schritte zum Abhaken. Schritte, die in der App stattfinden, haben einen *Öffnen*-Knopf zur richtigen Seite.

### Offline lesen

- Funktion „Offline lesen und vormerken“ (Standard aus): Zuletzt gesehene Seiten bleiben auf dem Gerät gespeichert. Ohne Verbindung steht unten „📴 Offline …“.
- **Buchungen vormerken:** Ist der Server weg (Neustart, Update, WLAN-Loch), werden Buchungen am Gerät vorgemerkt statt verloren zu gehen, z. B. Restgewicht, Verbraucht, Druck erfassen, Einkaufszettel, Kosten, Leerspulen. Einstellungen, Konten und Druckerbefehle werden nicht vorgemerkt.
- Ist der Server wieder da, fragt die App: *„Server wieder da: vorgemerkte Buchungen“* mit einer Liste zum Abhaken. **Ausgewählte übernehmen**, abwählen = verwerfen, **Später** oder **Alle verwerfen**. Was jemand anderes inzwischen geändert hat, kann dadurch überschrieben werden, im Zweifel abwählen. Was der Server ablehnt, wird danach aufgelistet.
- Das Vormerken geht auch über `http://`; das **Lesen ohne Verbindung** braucht **HTTPS** (eigene Domain oder Reverse-Proxy). Vorgemerktes gehört zum angemeldeten Konto; beim Abmelden wird der Lese-Speicher geleert.

<!--{/section}-->

<!--{section .kap #k21}-->

<!--{div .keep}-->

## 21. Einstellungen

<!--{.lead}-->
Die Einstellungen sind in aufklappbare Gruppen sortiert. Oben findet das Feld <i>Einstellung suchen</i> einen Eintrag direkt. Nur Admins sehen alle Gruppen.

<!--{div .pair .short}-->

<figure class="desk"><img src="../booklets/images/desk-set-printer.jpg" alt="Bildschirmfoto (PC): Drucker &amp; AMS: je Drucker eine Karte"><figcaption><span class="chip">PC</span>Drucker &amp; AMS: je Drucker eine Karte</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-set-printer.jpg" alt="Bildschirmfoto (Handy): Drucker einrichten"><figcaption><span class="chip m">Handy</span>Drucker einrichten</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

Je Drucker gibt es eine Karte mit Name, Modell, Verbindung, Kosten (Anschaffung, Lebensdauer, Watt) und Kamera-Test. Wie du einen Drucker verbindest und was am Drucker eingestellt sein muss, steht im Heft „Installation und Einrichtung“, Kapitel 7.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-set-account.jpg" alt="Bildschirmfoto (PC): Konto &amp; Benutzer" style="max-height:80mm"><figcaption><span class="chip">PC</span>Konto &amp; Benutzer</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-set-features.jpg" alt="Bildschirmfoto (PC): Funktionen an- und abschalten" style="max-height:80mm"><figcaption><span class="chip">PC</span>Funktionen an- und abschalten</figcaption></figure>

<!--{/div}-->

<table class="t">
    <tr><th style="width:40mm">Gruppe</th><th>Inhalt</th></tr>
    <tr><td>Konto &amp; Benutzer</td><td>Passwort (ein Wechsel meldet deine anderen Geräte ab), Zwei-Faktor-Anmeldung, Benutzer und Rollen, Startseite je Konto, Erreichbar (Heimnetz oder nur dieser PC), Zugriff von außen und, unter Windows ohne Docker, HTTPS. Die Wahl „Erreichbar“ gilt nach einem Neustart des Dienstes; unter Docker und im Home-Assistant-Add-on ist sie gesperrt. Ohne Admin-Recht heißt die Gruppe „Mein Konto“.</td></tr>
    <tr><td>Darstellung</td><td><b>Leiste unten anpassen</b> (eigene Bereiche je Konto), Ansicht für dieses Gerät (Handy, Tablet, PC), Hell/Dunkel/nach Uhrzeit, Stil, Akzentfarbe, Hintergrundbild, Drucker-Grafiken, Motiv beim Drucken. Ohne Admin-Recht zeigt die Gruppe nur die Geräte-Ansicht.</td></tr>
    <tr><td>Drucken für andere</td><td>Nur für mich, Für Freunde, Ich verkaufe (Kapitel 3); Name der Werkstatt, Datenschutz-Kontakt, Material-Erklärungen für Gäste, und mit dem Gast-Zugang „Gäste sind auch Kunden“ mit Impressum und Datenschutzerklärung (Kapitel 14); für Admins die Suche „Datenschutz: Namen in Freitexten“.</td></tr>
    <tr><td>Funktionen</td><td>Alle Bereiche ein- und ausschalten, gegliedert in aufklappbare Bereiche mit Suche. Funktionen mit eigenen Einstellungen (z. B. Zeitraffer, Ruhezeiten, Zusatzkamera) haben einen Link <b>„einstellen“</b>, der direkt zum passenden Abschnitt springt. Ab Werk aus sind zum Beispiel PV-Anlage, NFC-Aufkleber, Waage, Home Assistant, Spoolman-Schnittstelle und Modell-Bibliothek, ab Werk an zum Beispiel Wartung, Druckarchiv, Warteschlange, Trocknungsprotokoll, Leerspulen, Jahresrückblick und Import. Was du ausschaltest, behält seine Daten.</td></tr>
    <tr><td>Drucker &amp; Mehrfarb-Einheiten</td><td>Je Drucker eine Karte: Verbindung (mit „Im Netz suchen“, Kamera-Test, Rohdaten), Modell, Kosten, Kaufbeleg, Zusatzkamera, Filamentweiche, AMS des Druckers, verbaute Hotends, Diagnose, „Defekt melden“; ab zwei Druckern zugeklappt. Darunter die Schalter für alle Drucker (Name der Mehrfarb-Einheit, automatisch buchen, Kamerabild, Rollen selbst anlegen, Kamerasperre), dann Zeitraffer, Ruhezeiten und Statuslicht (WLED). Mit <i>+ Weiteren Drucker hinzufügen</i> kommt ein zweiter dazu; Kaufpreis, Lebensdauer und Leistung stehen je Drucker unter <i>Kosten dieses Druckers</i>. Erkennt die App eine neue Mehrfarb-Einheit, meldet sie „🧩 AMS erkannt“; abschalten kannst du das unter <i>Funktionen</i> mit „Mehrfarb-Einheit automatisch erkennen“. Einheiten weist du hier zu, am A1 mit dem Typ <i>AMS Lite</i>. Die Steckdose je Drucker wählst du unter <i>Strom &amp; Steckdosen</i>.</td></tr>
    <tr><td>Strom &amp; Steckdosen</td><td>Schalter Drucker aus/ein, Strompreis, Steckdosen (Shelly, Tasmota, FRITZ!DECT, Home Assistant, auch „Aus Home Assistant wählen“), Zugänge, Leerlauf, Heiz-Warnung, Rauch- und Temperaturmelder, einmaliger Import aus der Shelly Cloud (Kapitel 7 und 19).</td></tr>
    <tr><td>PV-Anlage</td><td>Einspeisevergütung und Netzbezug aus Home Assistant, nur Netzstrom kostet voll.</td></tr>
    <tr><td>Waage</td><td>Schlüssel für die Waage, „Rest sofort übernehmen“, „Erweiterte Waage (Stufe 2)“, „Rest mit Waage wiegen“, „Lager-Wiegen“ und die letzten Messungen der ESP32-Waage.</td></tr>
    <tr><td>Waage selbst bauen</td><td>Bauanleitung, Stückliste und Downloads der Waage (Kapitel 26). Immer da, auch bei ausgeschalteter Waage.</td></tr>
    <tr><td>Lager</td><td>Lagerorte und die Fächer deiner Drucker, QR-Codes und NFC, Leerspulen je Hersteller, Strichcodes, Filamentprofile aus dem Slicer, eigene Felder, Etikettendrucker (Funktion, ab Werk aus; nicht an echtem Gerät geprüft), Mehrfarb-Einheiten.</td></tr>
    <tr><td>Einkauf &amp; Bestellwesen</td><td>Schalter für den Einkauf, Preisprüfung (wie oft, mit oder ohne KI), Versandkosten, Lieferzeit je Händler, Bestellmails.</td></tr>
    <tr><td>Preise für die Berechnung</td><td>Strompreis (fest, nach Uhrzeit oder aus Home Assistant), Verbrauchsmaterial, Fehldruck-Aufschlag, Trocknen; je nach Funktion Marge, Stundensatz und MwSt. Den Verschleiß stellst du je Drucker ein.</td></tr>
    <tr><td>Auftragszettel</td><td>Die Schritte für neue Zettel (nur mit der Funktion Auftragszettel, Kapitel 15).</td></tr>
    <tr><td>Rechnungen &amp; Angebote</td><td>Nur mit der Funktion „Angebot, Rechnung und Buchhaltung“ (bei „Ich verkaufe“ an): Rechnungsangaben, Pflichtangaben, E-Rechnungsformat, Steuersätze, Textbausteine, Verkaufskanäle, wenn an, Testmodus (Kapitel 16).</td></tr>
    <tr><td>Benachrichtigungen &amp; E-Mail</td><td>ntfy, Telegram oder E-Mail, welche Meldungen, Ruhezeit, Telegram-Gruppe (Kapitel 23).</td></tr>
    <tr><td>Home Assistant</td><td>Lager, AMS-Fächer, Drucker und Wartung als Sensoren (über MQTT, einen Nachrichtendienst im Heimnetz, oder direkt), Statuskarte.</td></tr>
    <tr><td>Spoolman-Schnittstelle</td><td>Klipper/Moonraker, OctoPrint und OrcaSlicer lesen Rollen und melden Verbrauch.</td></tr>
    <tr><td>KI</td><td>Keine, eigener Server, Claude oder OpenAI-kompatibel (Kapitel 22).</td></tr>
    <tr><td>Datensicherung &amp; Export</td><td>Nächtliche Sicherung mit Aufbewahrung nach Stufen, Medienpaket, Komplettsicherung aufs NAS, Kopie auf Netzlaufwerk, Umziehen, <b>Aufbewahrung und Belegarchiv</b>, Import und Export, Beispieldaten und Zurücksetzen (Kapitel 24). Hier liegen auch <b>API-Schlüssel und Webhooks</b> für eigene Skripte und Prometheus (Funktion). Neue Schlüssel beginnen mit <code>lh_</code>, alte mit <code>ds_</code> gelten weiter.</td></tr>
    <tr><td>Zeitzone</td><td>Die Zone, in der die App Tage und Uhrzeiten rechnet. Gängige Zonen stehen oben in der Liste. Die Wahl gilt sofort, bleibt bei Updates erhalten und ersetzt den alten Eintrag in der Dienstdatei. Bei <i>Automatisch</i> steht in der Liste, welche Zone gerade gilt. Tagesdatum, Nachtsicherung, Zeitpläne und die Ruhezeit der Meldungen richten sich danach, die Uhrzeiten in der Oberfläche zeigt dein Gerät in seiner eigenen Zone.</td></tr>
    <tr><td>Speicherplatz</td><td>Freier Platz, was wie viel braucht, Grenzen und <b>Aufräumen mit Auswahl</b> (Kapitel 24).</td></tr>
    <tr><td>Modell-Bibliothek</td><td>Ablageort ändern, vorhandene Ordner verknüpfen oder übernehmen.</td></tr>
  </table>

<!--{.small}-->
Beträge liest die App überall gleich („1.234,50“ = 1234,50 €). Unlesbares oder Unsinniges lehnt sie mit einer Meldung ab, statt es still als 0 zu speichern; Zahlen in den Einstellungen haben sinnvolle Grenzen. „1.500“ heißt bei Gramm, Euro, Watt, Wartungsintervall und Lebensdauer des Druckers tausendfünfhundert, bei Arbeitszeit und Prozent eineinhalb. Ein Datum muss zwischen 1990 und 30 Jahren in der Zukunft liegen.

<!--{.small}-->
Gruppen erscheinen nur, wenn ihre Funktion an ist (z. B. PV-Anlage, Waage, Home Assistant, Spoolman, Modell-Bibliothek).

### Funktionen in Bereichen mit Suche

*Einstellungen › Funktionen* ist in aufklappbare Bereiche gegliedert. Oben steht ein Suchfeld „Funktion suchen …“, ein Stichwort eintippen, dann bleiben nur die passenden Schalter übrig.

### Update-Prüfung und Fehler melden

- **Update-Prüfung** (ab Werk an): Layerholm fragt zweimal am Tag bei GitHub nach einer neuen Version, zum ersten Mal kurz nach dem Start. Gibt es eine, sehen Admins das Fenster *Update verfügbar* mit der neuen und deiner Version, dem Datum und den wichtigsten Neuerungen.
  - *So installierst du* zeigt den Weg für deine Installation, mit einem Befehl zum Kopieren oder einem Verweis. Ab Werk installiert Layerholm nichts selbst. Diese Anleitungen im Fenster sind noch nicht auf echten Installationen geprüft.
  - Läuft gerade ein Druck, rät dir die App, mit dem Update zu warten.
  - *Später* holt das Fenster frühestens am nächsten Tag zurück, auch wenn du es nur schließt.
  - *Diese Version überspringen* lässt dich bis zur nächsten Version in Ruhe.
  - *Alle Änderungen ansehen* öffnet die Projektseite.
  
- **Updates auf Klick einspielen** (Linux, Proxmox und Windows, ab Werk aus): *Jetzt installieren* spielt die neue Version selbst ein. Dafür brauchst du beides:
  1. Den **Update-Helfer** auf dem Rechner.
     - Linux und Proxmox: Führe die Installation einmal mit `WITH_UPDATE_HELPER=1` aus. Den fertigen Befehl zeigt dir die App im Fenster *Update verfügbar* und unter *Mehr › Status & Updates*.
     - Windows: Starte einmal `Layerholm-Setup.exe` von der Projektseite und setze bei „Update-Helfer einrichten“ den Haken. Deine Daten und Einstellungen bleiben.
  2. Den Schalter *Einstellungen › Funktionen › Updates auf Klick einspielen*. Unter Windows schaltet ihn der Haken im Setup gleich mit ein.
  
  Nach einer Rückfrage sichert die App die Datenbank. Der Helfer lädt die neue Version, prüft ihre Signatur und spielt sie ein. Die App ist dabei ein paar Minuten weg. Startet die neue Version nicht oder bricht die Installation ab, läuft danach wieder die alte. Nach einem Stromausfall hilft unter Linux `bash layerholm/install.sh --rollback`, unter Windows das Setup von der Projektseite: Starte es noch einmal, deine Daten bleiben. Klappt etwas nicht, nennt dir die App den Grund und den Weg von Hand.
  - Während eines Drucks startet kein Update. Beendet jemand den Vorgang oder fährt den Rechner währenddessen herunter, steht danach „Das Update wurde unterbrochen“ da. Geprüft haben wir das Update auf Klick in einem Proxmox-Container mit Debian 12, dort auch mit einem echten Release von GitHub, und in einer virtuellen Maschine mit Windows 11 mit einem nachgestellten Release. Auf einem Raspberry Pi lief es noch nicht.
  - Das Windows-Setup hat kein gekauftes Zertifikat. Windows kann es deshalb sperren, zum Beispiel mit der „Intelligenten App-Steuerung“. Die App sagt dir das, und die alte Version läuft weiter. Schalte die Sperre dafür nicht aus. Diesen Fall haben wir an einem echten Rechner noch nicht geprüft.
  - Nur Admins können es starten, ein API-Schlüssel kann es nicht. Der Helfer läuft mit allen Rechten auf dem Rechner. Was das bedeutet, steht in der `SECURITY.md`. Entfernen: unter Linux `bash layerholm/install.sh --remove-update-helper`, unter Windows das Setup noch einmal starten und den Haken wegnehmen.
  
  Layerholm merkt sich die Antwort für dein Konto. Das Fenster wartet, solange ein anderes Fenster offen ist oder du tippst. Konten mit *Werkstatt* oder *Nur ansehen*, Gäste, Wandanzeige und Werkstatt-Tablet sehen es nicht. Unter *Mehr › Status & Updates* findest du *Jetzt prüfen*, *Update ansehen* und *Suche ausschalten*. Hast du Benachrichtigungen eingerichtet, bekommst du außerdem je Version eine Meldung. GitHub sieht bei der Abfrage deine Internet-Adresse und dass Layerholm fragt, deine Daten schickt die App nicht mit. Ausschalten kannst du die Suche im Einrichtungsassistenten (Schritt 5), unter *Mehr › Status & Updates* oder unter *Einstellungen › Funktionen*. Hattest du sie früher selbst ausgeschaltet, bleibt sie aus.

<figure class="desk"><img src="../booklets/images/desk-update.jpg" alt="Bildschirmfoto (PC): Das Fenster „Update verfügbar“ mit erfundener Beispielversion"><figcaption><span class="chip">PC</span>Das Fenster „Update verfügbar“ mit erfundener Beispielversion</figcaption></figure>

- **Fehler melden / Problem melden:** über den Käfer-Knopf oben auf jeder Seite, unter *Mehr › Problem melden*, oben in der *Hilfe* und im Dialog „Diagnose aufzeichnen“. Der Käfer trägt die Seite schon ein, *Nur ansehen* hat ihn nicht. Jeder Weg zeigt dir einen fertigen Text: Version, System, Gerät, Druckermodelle, Platz für deine Beschreibung und die Schritte zum Nachstellen. Dazu kommt eine Kurzdiagnose aus *Mehr › Status & Updates* mit der Zahl der Warnungen und Fehler je Bereich. Adressen, Namen, Seriennummern und Schlüssel stehen nicht darin. Du schickst den Text über GitHub oder per E-Mail an layerholm@gmail.com. Auf GitHub ist er öffentlich. Per E-Mail sieht der Entwickler deine Mailadresse. Beim Lesen hilft ihm die KI Claude von Anthropic. Die App selbst sendet nichts. Für GitHub tippst du auf *Text kopieren*, öffnest die Seite über den Link und fügst den Text dort ein. Für die E-Mail wählst du *Per E-Mail senden*, dein Mailprogramm öffnet sich. Mit *Bilder hinzufügen* nimmst du bis zu fünf Bilder dazu. Die App hängt sie nicht an: Du speicherst, kopierst oder teilst sie selbst. Lies den Text vor dem Absenden noch einmal durch. Bei einem Drucker-Problem wählst du *Drucker-Problem* und hängst die Diagnose-Datei selbst an.

### HTTPS unter Windows

Unter Windows ohne Docker kann die App selbst HTTPS, mit deinem eigenen Zertifikat. Ab Werk ist es aus. Du schaltest es im Setup auf der Seite *HTTPS* ein oder später unter *Einstellungen › Konto & Benutzer › HTTPS* (nur Admins, nur im Heimnetz). Die Status-Seite zeigt, wie lange das Zertifikat gilt und warum HTTPS nicht gestartet ist. Damit andere Geräte die Adresse erreichen, gibst du den Port in der Windows-Firewall frei; die App zeigt dir den Befehl.

### Gast-Zugang (optional)

Die Funktion „Gast-Zugang“ (*Einstellungen › Funktionen*, ab Werk aus) ist ein eigenes, kleines Gäste-Programm, das neben der App läuft. Der Windows-Dienst heißt noch „Layerholm Gast-Pforte“. Gäste melden sich dort mit Einladungslink und Konto an, stellen Druckwünsche, schreiben Nachrichten, laden Modelle hoch und sprechen Abholtermine ab, ohne je an die App zu kommen. Das ist der einzige Weg für Gäste: Die Benutzerverwaltung der App kennt nur Admin, Werkstatt und Nur ansehen. Du kannst den Gast-Zugang auch nur im Heimnetz betreiben. Unter Docker und im Add-on geht das nicht. Schaltest du den Gast-Zugang oder die Wünsche wieder aus, nimmt das Gäste-Programm weiter Wünsche an. Die App fragt darum vorher nach. Soll nichts mehr ankommen, tippe zuerst auf der Seite *Gäste* auf **Gast-Zugang sperren**. Du verwaltest alles auf der Seite *Mehr › Gäste* mit den Reitern Gäste, Fristen und Löschungen und Materialberatung (Kapitel 14). Einschalten und einrichten: Kapitel 14 und `OPERATION.md`. **Geprüft:** auf Windows 11 Neuinstallation, Gast-Anmeldung, Update und Rückweg, auf Debian 12 (Linux und Docker) Update und Rückweg. Aus dem Internet lief er beim Autor hinter Caddy mit echten Gästen. **Ungeprüft:** Fotos und Dateien von echten Gästen, ARM und NAS. Lade zuerst nur Testgäste ein.

**Antwortet der Gast-Zugang länger als 10 Minuten nicht,** schickt die App eine Meldung (abschaltbar unter den Meldungsarten) und bei Rückkehr eine Entwarnung.

**Docker und Add-on:** Dort kommen alle Gäste scheinbar von einer Adresse im Docker-Netz. Der Gast-Zugang behandelt darum jeden Gast als von außen: Er braucht HTTPS und den eingeschalteten Zugang von außen. Im Add-on trägst du den Proxy bei `guest_proxy` ein. Nur Netze in `GATEWAY_INNER_NETWORKS` zählen als innen. Unter Linux/Proxmox und Windows gilt das nicht.

<h4>Schlüssel des Gast-Zugangs erneuern</h4>

Nötig, wenn du vermutest, dass der Schlüssel zwischen App und Gast-Zugang in falsche Hände geraten ist. Einen Knopf gibt es dafür nicht. Unter Linux als root:

1. Gast-Zugang und App anhalten: `systemctl stop layerholm-gateway layerholm`
1. Den alten Schlüssel löschen: `rm /var/lib/layerholm-gateway/sync-key.json`
1. Einen neuen erzeugen: `runuser -u layerholm-gateway -- env GATEWAY_DATA_DIR=/var/lib/layerholm-gateway node /opt/layerholm/gateway/server.js --create-key`
1. Ihn für die App kopieren: `install -m 600 -o layerholm -g layerholm /var/lib/layerholm-gateway/sync-key.json /var/lib/layerholm/gateway-key.json`
1. Beide starten: `systemctl start layerholm-gateway layerholm`

<!--{.small}-->
Unter Docker und im Add-on löschst du `sync-key.json` im Ordner `gateway` des Datenordners (bei einer eingehängten alten Installation heißt er noch `pforte`) und startest den Container neu. Es geht nichts verloren, die erste Abfrage holt alles nach.

<h4>Gast-Zugang neu aufbauen</h4>

Nach dem Zurückspielen einer Sicherung (auch beim Umzug) oder wenn der Gast-Zugang neu aufgesetzt wurde oder seine Daten auf einem älteren Stand sind: *Mehr › Gäste › Fristen und Löschungen › Gast-Zugang neu aufbauen*. Die App legt fehlende Konten an und schickt Wünsche, Verlauf, Abholung, Termin und Abholfoto zurück. Modell-Dateien, Fotos und die Antworten der Materialberatung fehlen danach beim Gast. In der App bleiben die Dateien und Fotos. Gelöschte Gäste kommen nicht zurück (Löschliste). Gäste, deren Kapsel fehlt, brauchen eine neue Einladung. Ist die Datenbank des Gast-Zugangs defekt, lege `gateway.db` beiseite, starte den Gast-Zugang und baue ihn dann neu auf.

Liegt der Gast-Zugang auf einem älteren Stand, gleicht die App ihn auch ohne Neuaufbau an: kurz nach ihrem Start oder nach einer Unterbrechung und sonst alle fünf Minuten. Sie sperrt, befristet und löscht dort, was in deiner Liste schon so ist, schließt alte Einladungs- und Reset-Links und stellt den Zugang von außen so streng ein wie gewählt. Lockerer macht sie nichts. Jeder Eingriff steht mit der Nummer des Kontos im Ereignisprotokoll. Nach dem Zurückspielen gelten im Gast-Zugang wieder die Passwörter und zweiten Faktoren von damals. Kennt jemand ein altes Passwort, sperre den Gast oder setze seinen Zugang zurück.

<!--{.small}-->
Datenschutz: Der Gast-Zugang zeigt Gästen einen vollständigen Hinweis. Trage Name und Kontakt der Werkstatt unter *Drucken für andere* ein. Die Vorlage `docs/legal/PROCESSING-RECORD.md` im Projekt auf GitHub listet alle Daten und Fristen.

<h4>Fotos der Gäste</h4>

Gäste hängen Fotos an einen Wunsch und an ihre Nachrichten, zum Beispiel ein kaputtes Teil oder eine Skizze mit Maßen. Die Funktion heißt *Gast-Zugang: Fotos der Gäste* (*Einstellungen › Funktionen*) und ist ab Werk aus. Ist sie aus, sehen Gäste kein Fotofeld, und der Gast-Zugang lehnt Uploads ab.

Der Gast-Zugang braucht dafür eine Virenprüfung. Trage unter `GATEWAY_CLAMD` den Weg zu einem laufenden clamd (Dienst des Virenscanners ClamAV) ein (Anleitung: `OPERATION.md`, Abschnitt „Wünsche, Nachrichten, Dateien, Abholung“). Ohne eingetragenen Scanner sehen Gäste kein Fotofeld. Antwortet der Scanner nicht, liest der Gast eine Meldung. Willst du Fotos ohne Virenprüfung zulassen, setzt du `GATEWAY_IMAGE_SCAN=0`. Das entscheidest du bewusst; der Gast-Zugang schaltet die Prüfung nie von selbst ab.

Was der Gast-Zugang mit jedem Foto macht:

1. Er liest den Typ aus dem Inhalt. Erlaubt sind JPEG, PNG und WebP. SVG, GIF und animierte Bilder weist er ab. Was hinter dem Bildende hängt, etwa ein Archiv, schneidet er ab. HEIC (das Standardformat neuerer iPhones) nimmt er nicht an; der Gast liest, wie er es als JPEG speichert.
1. Er prüft die Größe in Pixeln (höchstens 6000 Pixel Kantenlänge und 24 Megapixel), damit kein winziges Bild einen riesigen Speicherbedarf versteckt.
1. Er entfernt Standort (GPS), Aufnahmezeit, Kameradaten, XMP, Farbprofile und Kommentare. Nur die Drehung der Kamera bleibt, damit das Foto richtig herum steht. Bei PNG und WebP entfällt auch sie.
1. Erst dann speichert er das Foto. Deine App bekommt nur diese bereinigte Fassung und prüft sie noch einmal (Typ, Größe, Prüfsumme).

Die Grenzen stellst du in der Datei `gateway.env` ein: `GATEWAY_IMAGE_MAX_MB` (Größe je Foto, Vorgabe 6, höchstens 25) und `GATEWAY_IMAGES_PER_WISH` (Fotos je Wunsch samt Nachrichten, Vorgabe 6, höchstens 20). Jeder Gast darf am Tag 30 Fotos hochladen.

In der App erscheinen die Fotos am Wunsch und bei der Nachricht als Vorschau. Ein Klick öffnet das Foto groß. Nur Konten mit Zugriff auf Wünsche sehen sie; die Rolle *Nur ansehen* sieht keine Fotos. Die Fotos gehören zu den Daten des Gasts: Die Auskunft nennt sie mit Art, Größe und Zeit, und das Löschen des Gasts oder des Wunschs löscht sie in App und Gast-Zugang. Für Fotos ohne Wunsch gilt dieselbe Frist wie für lose Dateien (24 Stunden). Die Datenschutzerklärung des Gast-Zugangs führt die Fotos auf.

<!--{.small}-->
Grenzen: Der Gast-Zugang entfernt Metadaten, er rechnet das Bild nicht um. Ein Foto mit Gesicht oder Hausnummer im Bild bleibt, wie es ist. Beim Neuaufbau des Gast-Zugangs schickt die App Fotos nicht zurück; die Kopien in der App bleiben erhalten.

### Statuskarte für Home Assistant

*Einstellungen › Home Assistant* › **Statuskarte für HA** erzeugt aus den gesendeten Sensoren den Text für eine Dashboard-Karte (Drucker, Lager, AMS-Fächer). In Home Assistant: Dashboard bearbeiten › *Karte hinzufügen* › ganz unten *Manuell* › einfügen.

**Sensoren einrichten:** Schalte unter <span class="ui">Einstellungen › Funktionen</span> *Home Assistant* ein und öffne <span class="ui">Einstellungen › Home Assistant</span>. Wähle *Über MQTT* (empfohlen; ein MQTT-Broker ist ein Nachrichtendienst im Heimnetz, du trägst Adresse, Port, Benutzer und Passwort ein) oder *Direkt* (Adresse und Zugangsschlüssel von Home Assistant, im Add-on bleiben beide leer). Nach dem Speichern tauchen die Sensoren von selbst auf: Lagerbestand, fällige Wartung, freier Speicher, Drucker und AMS-Fächer. Das MQTT-Passwort bleibt bei Layerholm.

**Spoolman-Schnittstelle einrichten:** Schalte unter <span class="ui">Einstellungen › Funktionen</span> die Schnittstelle ein, dann unter <span class="ui">Einstellungen › Spoolman-Schnittstelle</span> den Haken *Schnittstelle einschalten*. Trag im anderen Programm (Klipper, OctoPrint, OrcaSlicer) als Spoolman-Adresse die Adresse deiner App ein. **Achtung:** Die Schnittstelle hat keine Anmeldung, weil Spoolman-Programme keine kennen. Nur Geräte im Heimnetz erreichen sie; unter *Nur diese Geräte* beschränkst du sie auf einzelne IP-Adressen. Den Verbrauch bucht die App gesammelt einmal pro Minute. Bucht sie den Druck desselben Druckers schon selbst, zieht sie den gemeldeten Verbrauch nicht noch einmal ab. Hat der Drucker während eines Drucks auf eine andere Rolle gemeldet, fragt „Druck erfassen“, ob die Gramm dorthin zurück sollen.

<!--{/section}-->

<!--{section .kap #k22}-->

<!--{div .keep}-->

## 22. KI (optional)

<!--{.lead}-->
Die App kommt ohne KI aus. Eine KI hilft beim Lesen von Bestellmails unbekannter Shops, bei freien Fragen an den Telegram-Bot, bei Preisen auf Shopseiten ohne maschinenlesbare Daten, beim Auslesen von Kaufbelegen und beim Etikett-Foto einer neuen Rolle (Funktion, ab Werk aus).

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-set-ai.jpg" alt="Bildschirmfoto (PC): Einstellungen › KI: Claude ausgewählt"><figcaption><span class="chip">PC</span>Einstellungen › KI: Claude ausgewählt</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-set-ai.jpg" alt="Bildschirmfoto (Handy): KI-Anbieter wählen"><figcaption><span class="chip m">Handy</span>KI-Anbieter wählen</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<table class="t">
    <tr><th style="width:44mm">Anbieter</th><th>Was du brauchst</th><th style="width:36mm">Daten</th></tr>
    <tr><td><b>Keine KI</b></td><td>Nichts. Bekannte Shops (Bambu Lab, Sunlu, Amazon, Polymaker, Filament Unger u. a.) werden trotzdem sofort erkannt; andere Bestellungen trägst du von Hand ein.</td><td>bleiben zu Hause</td></tr>
    <tr><td><b>Eigener KI-Server (Ollama)</b></td><td>Ein Rechner oder Container im Heimnetz mit Ollama und einem Modell (z. B. qwen2.5:3b-instruct). Kostenlos, braucht aber Rechenleistung; eine Mail dauert 1–3 Minuten.</td><td>bleiben zu Hause</td></tr>
    <tr><td><b>Claude (Anthropic-API)</b></td><td>Einen API-Schlüssel von console.anthropic.com. Voreingestellt ist ein kleines, günstiges Modell. Antwort in Sekunden.</td><td>Mailtext geht an den Anbieter (Schwärzung siehe unten)</td></tr>
    <tr><td><b>OpenAI-kompatibel</b></td><td>Adresse, Modell und Schlüssel eines Dienstes mit OpenAI-Schnittstelle: OpenAI, Mistral, Groq, OpenRouter, oder LM Studio auf dem eigenen PC.</td><td>wie Claude; mit LM Studio bleibt alles zu Hause</td></tr>
  </table>

<!--{div .tip .warn tight}-->
**Abo ≠ API:** Ein normales Claude- oder ChatGPT-Abo lässt sich hier nicht verwenden. Du brauchst einen API-Schlüssel, abgerechnet nach Nutzung, bei ein paar Bestellmails im Monat sind das Cent-Beträge. Der Schlüssel liegt in der Datenbank der App (also auch in deren Sicherungen) und wird nie wieder angezeigt.
<!--{/div}-->

**Schwärzung:** Vor dem Senden entfernt die App Name, Anschrift, E-Mail-Adressen (bis auf die Shop-Domain), Telefonnummern und IBAN aus dem Text. Diese automatische Schwärzung kann nicht jede Angabe sicher erkennen. Willst du das Risiko nicht eingehen, nutze Ollama im Heimnetz. Läuft dein Ollama auf einem Server im Internet, schwärzt die App dafür genauso. **Kaufbelege** (nur wenn die festen Regeln nichts finden) gehen an eine KI außerhalb des Heimnetzes standardmäßig ebenso geschwärzt und ohne Foto hinaus; im Kaufbeleg unter *Automatisch auslesen* lässt sich „ungeschwärzt“ wählen. Eine KI im Heimnetz (Ollama, LM Studio) bekommt den Beleg unverändert.

**Andersherum:** Mit der Funktion „KI-Assistent-Schnittstelle (MCP)“ (ab Werk aus, braucht „API-Schlüssel und Webhooks“) fragt ein KI-Assistent wie Claude dein Lager, deine Drucker und deine Warteschlange ab. Er liest nur; den Einkaufszettel ändert er nur mit einem Schreib-Schlüssel.

*Verbindung testen* prüft Schlüssel und Modell, ohne etwas zu kosten. Möchtest du die KI-Preisprüfung nicht, schaltest du sie unter <span class="ui">Einstellungen › Einkauf &amp; Bestellwesen › Preisprüfung</span> ab.

<!--{/section}-->

<!--{section .kap #k23}-->

<!--{div .keep}-->

## 23. Benachrichtigungen und Telegram-Bot

<!--{.lead}-->
Wichtige Ereignisse kommen aufs Handy, wahlweise über **ntfy** (kein Konto nötig), einen eigenen **Telegram-Bot** oder **E-Mail** (Funktion „E-Mail“).

<!--{div .cols}-->

<!--{div}-->

### Meldungen

**Sicherheitsmeldungen sind immer an:** Ein Melder schlägt an, ein Melder fällt aus oder ist wieder da, beim Notfall-Knopf oder nach einem Alarm ist etwas nicht ausgegangen, ein Trockner lässt sich nicht abschalten. Sie kommen sofort, auch in der Ruhezeit, über jeden Weg, den du eingerichtet hast (Telegram mit Gruppe, ntfy, E-Mail, Webhooks), bei ntfy und E-Mail als dringend markiert. Die Schalter der Funktionen *E-Mail* und *Telegram-Gruppe* halten sie nicht auf. Ist kein Weg eingerichtet, erfährst du von einem Alarm nichts. Die App sagt das beim Rauchmelder.

Den Weg wählst du unter *Einstellungen › Benachrichtigungen &amp; E-Mail* (*Aus*, *ntfy*, *Telegram* oder *E-Mail*), *Testnachricht senden* prüft die Verbindung. Jede Meldung kommt nur einmal, bis sich die Lage wieder ändert. Für „fast leer“ stellst du die Grenze in Gramm ein; bei kleinen Rollen kommt die Meldung erst, wenn höchstens ein Viertel übrig ist (bei 50 g also 12 g). Alle anderen Meldungen schaltest du einzeln ab:

- ✅ Druck fertig oder abgebrochen: Start, Ende, Dauer (dazu die geplante Zeit aus der Datei), Dateiname und Platte, Filament je Rolle mit Rest danach (g und %), kWh, Kamerabild und eine Warnung, wenn dadurch eine Rolle fast leer ist. Bei Abbruch schätzt die App den Verbrauch anteilig. Knöpfe *Gut · Mängel · Fehldruck*. Ist der Druck noch nicht gebucht (gebucht wird sonst schon beim Start), bucht ein Tipp darauf mit den vorgeschlagenen Rollen; Projekt, Grund und Notiz trägst du später unter *Drucker › Verlauf* nach. Diese Buchungsknöpfe gibt es nur, wenn die App für jedes Filament eine Rolle eindeutig erkannt hat.
- ⏸ Pause mit Grund im Klartext (Spaghetti, Filamentende …) und Bild.
- 🧊 Teil kann runter, sobald das Bett unter die eingestellte Temperatur fällt (Standard 35 °C).
- Rolle im AMS fast leer, Mindestbestand, Trocknen fertig oder Trockner ausgeschaltet, neu erkanntes AMS oder neue Bambu-Rolle, neu erkannte Steckdose.
- Wunschpreis erreicht, günstiger, wieder lieferbar.
- Wartung fällig; ein Gast hat sein Konto gelöscht.
- Beim Druckstart (sobald die Druckdatei da ist): Filament reicht vielleicht nicht („braucht 180 g, Rest ca. 120 g“) oder das falsche Material ist geladen. Viele Drucker heizen gleichzeitig (Funktion „Heiz-Warnung“).
- Speicherplatz knapp, Gast-Zugang länger weg, neue Version (Funktion „Update-Prüfung“). Die volle Liste mit Häkchen steht in den Einstellungen.
- Neuer oder geänderter Druckwunsch, ohne Namen und Inhalt; fällige Mahnungen (bei „Ich verkaufe“); Sicherung gescheitert; Monatsbericht.
- Drucker im Leerlauf, Trocknen empfohlen, lange unbenutzte Rollen (montags), Lager zu feucht, Virensignaturen veraltet, Drucker-Zertifikat weicht ab, verliehene Rolle überfällig, Liefertermin naht, neue IP-Adresse der Steckdosenleiste, Probleme mit dem Belegarchiv.
- 🛡 **Gast-Zugang: Sicherheit** (ab Werk an): kommt auch in der Ruhezeit und, wenn du es eingestellt hast, zusätzlich per E-Mail, höchstens einmal je Art und Stunde, ohne Namen, Adressen und Inhalte. Was sie auslöst und was du dann tust: Kapitel 27.

Bei mehreren Druckern steht in den meisten Meldungen zum Drucker sein Name. Eine **Ruhezeit** (z. B. 22–7 Uhr) hält nachts alles Normale zurück. Dringendes kommt sofort: Sicherheitsmeldungen (Rauchmelder, Notfall-Knopf, Trockner geht nicht aus), Druckerfehler, Pausen, Abbrüche, Warnungen beim Druckstart, ein Virenfund in einem Gast-Upload, ein abweichendes Drucker-Zertifikat, fast voller Speicher, Probleme mit Sicherung oder Belegarchiv, eine geänderte Sicherungsverschlüsselung sowie Ausfall und Sicherheit des Gast-Zugangs. Den Rest sammelt die App und schickt ihn am Morgen mit der Uhrzeit, ohne Foto und Video. Die Ruhezeit stellst du unter <span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail</span> ein. **Geht eine Meldung nicht raus** (Telegram, ntfy oder der Mailserver sind nicht erreichbar), bleibt sie in der Warteschlange, bis der Versand klappt oder die Frist unten abläuft.

Layerholm versucht es nach 1, 5 und 15 Minuten neu, danach jede Stunde. Klappt ein Versand, schickt die App die übrigen wartenden gleich hinterher, die älteste zuerst. Dringende Meldungen versucht sie sofort, auch wenn ältere noch warten. Gleiche Meldungen hält die Warteschlange nur einmal. Telegram oder ntfy, die Telegram-Gruppe und die zusätzliche E-Mail stellt die App getrennt zu: Scheitert einer dieser Wege, bekommen die anderen die Meldung trotzdem, und nur der gescheiterte bekommt sie später. Den Fehler jedes Wegs zeigt *Mehr › Status & Updates*. Eine normale Meldung, die drei Tage lang nicht ankommt, verwirft die App, eine dringende nach 14 Tagen, und schreibt das ins Protokoll.

**Lehnt der Empfänger eine Meldung wegen ihres Inhalts ab** (Webhook, Telegram, ntfy oder Mailserver, zum Beispiel weil sie zu groß ist), gehen die nächsten trotzdem raus. Die abgelehnte versucht die App noch viermal und verwirft sie dann. Das Protokoll nennt sie, *Mehr › Status & Updates* zeigt einen Hinweis, bei Webhooks auch die Webhook-Liste. Eine erfolgreiche Testnachricht entfernt ihn.

<!--{/div}-->

<!--{div}-->

<!--{.small style="color:var(--muted)"}-->
ntfy oder einen eigenen Telegram-Bot einrichten: Heft „Installation und Einrichtung“, Kapitel 9.

### Befehle

<table class="t">
        <tr><td><code>/drucker</code></td><td>Status aller Drucker</td></tr>
        <tr><td><code>/ams</code></td><td>AMS-Belegung</td></tr>
        <tr><td><code>/bild</code></td><td>Kamerabild</td></tr>
        <tr><td><code>/bestand petg</code></td><td>Bestand eines Materials</td></tr>
        <tr><td><code>/rolle grün</code></td><td>Rolle suchen (Material, Farbe, Hersteller)</td></tr>
        <tr><td><code>wo ist Regal 1</code></td><td>Nennst du genau den Namen eines Lagerorts, zeigt der Bot, was dort liegt</td></tr>
        <tr><td><code>/knapp</code>, <code>/warenkorb</code></td><td>Was fehlt, Einkaufszettel</td></tr>
        <tr><td><code>/angebote</code>, <code>/kosten</code></td><td>Günstiges heute, Kosten</td></tr>
        <tr><td><code>/wunsch</code>, <code>/hilfe</code></td><td>Wunschzettel, alle Befehle</td></tr>
        <tr><td><code>/warteschlange</code>, <code>/wuensche</code></td><td>Geplante Drucke, offene Druckwünsche</td></tr>
        <tr><td><code>/k petg grün</code></td><td>K-Wert und Flow je Düse</td></tr>
        <tr><td><code>/kleinteile m3</code>, <code>/deckel 12</code></td><td>Kleinteile-Bestand, Rolle zu einem Deckel</td></tr>
        <tr><td><code>/feuchte</code>, <code>/wartung</code></td><td>Luftfeuchte im Lager, fällige Wartung</td></tr>
        <tr><td><code>/system</code>, <code>/fehler</code></td><td>Läuft alles? Letzte Fehler aus dem Protokoll</td></tr>
      </table>

„petg schwarz“ als Text reicht ebenfalls: Antwort mit Ort oder AMS-Fach und Rest. Freie Fragen („Wie viel schwarzes PETG habe ich noch?“) beantwortet nur eine eingerichtete KI (Kapitel 22), die Antwort braucht bei einem eigenen KI-Server etwa 1 Minute. `/drucker` zeigt auch die aktuelle Leistung von Drucker und Mehrfarb-Einheit und den Verbrauch heute (mit Mess-Steckdose). Der Bot antwortet nur dem eingetragenen Chat, nimm dafür am besten deinen privaten Chat mit dem Bot, keine Gruppe: `/fehler` und `/system` zeigen Admin-Wissen (Fehlermeldungen, Pfade). Namen von Gästen, Kunden oder Leihnehmern nennt der Bot nirgends, auch nicht in `/wuensche`, `/warteschlange` und den Mahn- und Verleih-Erinnerungen.

<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

### E-Mail: Meldungen und Mailserver

- **Meldungen zusätzlich per E-Mail:** Mit der Funktion „E-Mail“ (*Einstellungen › Funktionen*) gibt es neben ntfy oder Telegram das Häkchen *Meldungen zusätzlich per E-Mail* (Vorgabe aus). Jede Meldung geht dann an den gewählten Weg und als Mail an die Adresse unter „Meldungen an“ (leer: die Absender-Adresse). Ruhezeit und Meldungsarten gelten für beide. Ist ein Mailserver eingerichtet und das Häkchen aus, bietet die App dort *Auch per E-Mail schicken* an. Scheitert die Mail, kommt die Meldung auf dem anderen Weg trotzdem an, und umgekehrt; den Fehler der Mail zeigt die App direkt bei den Benachrichtigungen. „E-Mail“ lässt sich weiter auch als einziger Kanal wählen.
- **Mailserver eintragen:** *Einstellungen › Benachrichtigungen &amp; E-Mail › E-Mail-Versand* (Einrichtung: Heft „Installation und Einrichtung“, Kapitel 9). Schaltest du die Funktion „E-Mail“ ein, baut sich die Seite sofort neu auf.
- **Fehler bleiben lesbar:** Schlägt Speichern oder die Test-Mail fehl, steht der volle Fehlertext in einem Kasten unter den Knöpfen, markierbar und mit *Kopieren*. Er bleibt, bis ein neuer Versuch klappt. Darüber erklärt ein Satz die häufigen Fälle: ein Zertifikat, dem die App nicht traut, abgelehnte Anmeldung, Mailserver nicht erreichbar, Port und Verbindung passen nicht zusammen. Passwort, Anmeldezeilen und Empfänger stehen nirgends im Fehler oder im Protokoll.
- **Zertifikat anheften:** Ein NAS im Heimnetz zeigt oft sein selbst ausgestelltes Standardzertifikat. Scheitert die Test-Mail daran, zeigt die App unter dem Fehler Aussteller, Name, Ablaufdatum und Fingerabdruck. Vergleiche den Fingerabdruck mit dem in deinem NAS (DSM › Sicherheit › Zertifikat) und tippe auf *Diesem Zertifikat vertrauen*. Nach einer Rückfrage merkt sich die App genau dieses Zertifikat und testet gleich noch einmal. Danach gilt die normale Prüfung zuerst; nur wenn sie scheitert, reicht ein Zertifikat mit genau diesem Fingerabdruck. Passt er nicht, bricht die App ab, bevor Benutzer oder Passwort hinausgehen. Unter dem Formular steht *Angeheftetes Zertifikat* mit *Vergessen*. Ändern sich Mailserver oder Port, fällt es von selbst weg. Die Anmeldung über eine unverschlüsselte Verbindung bleibt gesperrt.

<!--{div .tip .warn tight}-->
**Erprobt:** Mailversand mit angeheftetem Zertifikat über den Mailserver eines Synology-NAS. **Ungeprüft:** andere Mailanbieter.
<!--{/div}-->

### Telegram-Gruppe und Druckdatei per Telegram

- **Telegram-Gruppe** (Standard aus): Bot in die Gruppe holen, dort **von deinem eigenen Telegram-Konto** `/gruppe` schreiben (von anderen nimmt der Bot das nicht an), in der App unter *Einstellungen › Benachrichtigungen &amp; E-Mail › Telegram-Gruppe* bestätigen. In der Gruppe gehen nur /drucker, /bestand, /rolle, /ams, /warteschlange, /knapp, /wuensche und /hilfe, kein Kamerabild, keine Kosten, kein Protokoll, keine KI, keine Dateien. Ausgewählte Meldungsarten kommen zusätzlich in die Gruppe, ohne Knöpfe zum Buchen und ohne Fotos/Videos (vorausgewählt: Druck fertig, Trocknen fertig, Druckerfehler, Druckwunsch, Monatsbericht).
- **Druckdatei per Telegram:** eine geslicte Datei (.gcode.3mf, .3mf, .gcode, .bgcode, bis 20 MB, die Grenze setzt Telegram für Bots) an den Bot schicken, sie liegt dann in der Warteschlange. Nur aus dem eigenen Chat, nicht aus der Gruppe.

### Monatsbericht

Am 1. des Monats ab 9 Uhr kommt per Telegram, ntfy oder E-Mail eine Zusammenfassung des Vormonats: Drucke und Fehldrucke, Stunden, Filament je Material, Druckkosten, häufigste Modelle, gekaufte und leer gedruckte Rollen, sonstige Ausgaben, Zahlungseingänge auf Rechnungen und der Lagerbestand. Unter *Einstellungen › Datensicherung &amp; Export*: *Letzten Monat ansehen* und *Jetzt schicken*. Eigene Benachrichtigungsart „Monatsbericht“.

<!--{/section}-->

<!--{section .kap #k23b}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### So sehen die Nachrichten aus

<!--{style="max-width:170mm"}-->
Beispiele aus dem Telegram-Chat mit dem eigenen Layerholm-Bot (Beispieldaten). Links Meldungen nach einem Druck, rechts eine Pause am zweiten Drucker und Fragen an den Bot.

<!--{div .tg2}-->

<figure><img src="../booklets/images/tg-one.jpg" alt="Meldung „Druck fertig“ mit Vorschau, Verbrauch je Rolle und Knöpfen zum Bewerten; danach „Teil kann runter“ und die Warteschlange."><figcaption><b>Druck fertig</b> mit Vorschau, Verbrauch je Rolle und Knöpfen zum Bewerten; danach „Teil kann runter“ und die Warteschlange.</figcaption></figure>

<figure><img src="../booklets/images/tg-two.jpg" alt="Meldung „Pause“ mit Grund, /drucker für beide Drucker, Suche „petg blau“, eine freie Frage und Wunschpreis."><figcaption><b>Pause</b> mit Grund, <code>/drucker</code> für beide Drucker, Suche „petg blau“, eine freie Frage und Wunschpreis.</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{.small style="color:var(--muted)"}-->
Mit Kamera am Drucker (LAN-Liveview an) kommt statt der Vorschau ein echtes Foto vom Ergebnis. Ein Tipp auf *✓ Gut*, *~ Mängel* oder *✗ Fehldruck* bewertet den Druck direkt, ohne die App zu öffnen.

<!--{div .tip .warn tight}-->
**Freie Fragen brauchen eine KI:** Befehle wie `/drucker`, `/bestand` und kurze Suchen wie „petg schwarz“ beantwortet der Bot immer selbst. Ganze Fragen wie „Wie viel PLA habe ich insgesamt noch?“ beantwortet nur eine KI, eigener Server, Claude oder OpenAI-kompatibel (Kapitel 22). Ohne KI antwortet der Bot mit einem Hinweis und verweist auf `/hilfe`.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k24}-->

## 24. Sicherung, Papierkorb, Import und Export

<!--{.lead}-->
Damit nichts verloren geht, sichert die App sich selbst, und Gelöschtes lässt sich zurückholen.

<!--{div .cols}-->

<!--{div}-->

### Sicherung

- Jede Nacht ein **Sicherungspaket** mit Datenbank, Kaufbelegen und eigenen Grafiken. Die App behält Sicherungen nach Stufen (Vorgabe: 7 Tage, 4 Wochen, 12 Monate). Herunterladen oder zurückspielen unter <span class="ui">Einstellungen › Datensicherung &amp; Export</span>; dort gibt es auch *Aktuelle Datenbank herunterladen*. Die Pakete erkennst du am Namen: `layerholm-media-…tar` (Medienpaket), `layerholm-complete-…tar` (Komplettsicherung) und `layerholm-migration-…tar` (Umzugspaket, mit `-database-only` nur die Datenbank).
- **Jetzt sichern** legt sofort ein neues Paket an und ersetzt das heutige; das erste Paket des Tages bleibt als `layerholm-JJJJ-MM-TT-HHMM.tar` („früherer Stand“) in der Liste, bis du an einem späteren Tag sicherst oder die Nachtsicherung läuft. Weitere Zwischenstände ersetzt die App. Hast du dazwischen die Verschlüsselung ein- oder ausgeschaltet, ersetzt die App das Paket mit dem anderen Zustand nicht.
- Löschst oder benennst du den Ordner für Sicherungen oder Druckdateien um, legt die App ihn neu an. Den Ordner „Warteschlange“ im Druckordner legt sie erst beim nächsten Start wieder an. Die Dateien aus dem alten Ordner holt das nicht zurück.
- **Verschlüsseln:** Unter <span class="ui">Einstellungen › Datensicherung &amp; Export</span> legst du einmal ein Passwort fest (mindestens 10 Zeichen). Danach zeigt die App **einmal** einen **Wiederherstellungscode** zum Ausdrucken. Die Einrichtung fragt danach, der Schritt lässt sich überspringen; dann liegen die Pakete im Klartext, auch auf dem NAS, und die Übersicht warnt. Die Nachtsicherung braucht das Passwort nicht, das Zurückspielen und der Umzug schon. **Passwort und Code weg = Sicherung weg:** Die App speichert keins von beiden, und niemand kann die Pakete ohne eins davon öffnen. Bewahre beides getrennt von Layerholm auf (Passwortmanager, Code im Tresor).
  - **Was schon da ist, bleibt offen:** Pakete und `before-…`-Dateien (früher `vorher-…`) von vor dem Einschalten bleiben unverschlüsselt liegen, im Ordner `backups` des Datenordners (Linux `/var/lib/layerholm/backups`, Windows `C:\ProgramData\Layerholm\backups`, Docker `data/backups`) und auf dem NAS-Ziel. Nach dem Einschalten zeigt *Datensicherung* im Abschnitt Verschlüsselung, wie viele unverschlüsselte Pakete noch im Ordner `backups` liegen (Anzahl, Größe, ältestes Datum). Der Knopf „Unverschlüsselte Pakete löschen“ entfernt sie nach einer Rückfrage; er löscht nur Pakete von Layerholm im Ordner `backups`, nie verschlüsselte, nie das Belegarchiv, und lässt Stände für den Rückweg, Stände vor dem Zurückspielen oder Zurücksetzen aus den letzten 7 Tagen und das Medienpaket liegen, bis ein verschlüsseltes da ist. Auf dem NAS-Ziel löschst du selbst. Die Liste unter *Datensicherung* markiert sie mit „NICHT verschlüsselt“. Ist die Verschlüsselung an, spielst du ein Klartext-Paket nur nach einer Warnung und einer zweiten Bestätigung zurück, auch beim Umzugspaket und beim NAS. Eine unverschlüsselte Kopie aus der Home-Assistant-Sicherung lehnt die App dann ab: Schalte dafür vorher die Verschlüsselung aus. *Alles zurücksetzen* ohne *Einstellungen behalten* verlangt den Haken *Verschlüsselung der Sicherungen ausschalten*.
  - Die Nachtsicherung nimmt nur neue oder geänderte Belege mit und braucht weniger Platz. Das Belegarchiv (Belege, Rechnungen, Kunden-CSV) bleibt immer unverschlüsselt und lesbar; die Seite nennt seinen Ort. Ist der Schlüssel unbrauchbar, schreibt Layerholm keine Sicherung, auch keine unverschlüsselte, und sperrt Zurückspielen und *Alles zurücksetzen*: Richte die Verschlüsselung neu ein oder schalte sie bewusst aus. Neue Sicherungen liegen nach dem Ausschalten im Klartext, ältere verschlüsselte öffnest du weiter mit ihrem Passwort. Kann die App beim Verschlüsseln nicht schreiben, etwa weil die Platte voll ist (vor Update, Umstieg, Rückweg, Zurückspielen oder beim Zusammenführen der Sorten), bricht sie den Vorgang ab, löscht den unverschlüsselten Zwischenstand, nennt die Ursache und lässt die laufende Fassung, wie sie war; eine Klartext-Datei entsteht dabei nie. Steht die Oberfläche nicht, hilft der Befehl `--encryption-off` (Heft „Installation und Einrichtung“, Kapitel 21, „Notfälle: Zugang verloren“).
- **Medienpaket:** Läuft keine Komplettsicherung oder ist sie seit 14 Tagen gestört, kommen Fotos und Clips einmal pro Woche in ein eigenes Paket (die zwei neuesten bleiben, mit NAS-Kopie im Container nur das neueste). Wiederherstellen: erst die Sicherung zurückspielen. Fotos und Clips holst du aus der Komplettsicherung. Gibt es keine, nimmst du das Medienpaket.
- **Komplettsicherung aufs NAS** (Standard aus): alles samt Bibliothek, Druckarchiv und Zeitraffer nach eigenem Zeitplan. Die Dateien im Druckordner sind nicht dabei. Der Zeitplan startet sie nie während eines Drucks. „Was ist wo gesichert“ warnt, wenn etwas nur im Container liegt.
- **Umzugspaket** (*Umziehen*): Datenbank mit Konten und Einstellungen, Bibliothek, Druckarchiv, Warteschlange, Fotos, Kaufbelege, Modelle der Gäste, Hintergrundbild und Druckgrafik. Nicht dabei sind eigene Etiketten-Clips, Zeitraffer und die Dateien im Druckordner. **Papierkorb und Änderungsprotokoll ziehen nicht mit um.** Hol vorher zurück, was du aus dem Papierkorb noch brauchst.
- **Zurückspielen:** Vorher sichert die App den aktuellen Stand („Stand vorher“, ganz oben in der Liste), du kannst es also wieder umkehren; die Sicherung wird vorher geprüft, und es muss genug Platz da sein. **Aktuell bleiben** Konten, Passwörter, API-Schlüssel und Einladungen, alle Rechnungen mit Zahlungen und Mahnungen (die Nummern laufen weiter) sowie Projekte und Kunden, zu denen es eine Rechnung gibt; gelöschte Gäste und anonymisierte Kunden bleiben gelöscht. Auch Webhooks, Zugänge und Ziele (NAS, E-Mail, Telegram, KI, Home Assistant) bleiben aktuell. Das gilt auch für eine Rechnung zu einem Beispielprojekt, die du selbst gestellt hast. Zurück kommen Lager, Drucke und fast alles Übrige. Ist die Sicherung so alt, dass ihr die Listen für Rollen-Fotos, Angebots-Fotos oder Wunsch-Teile fehlen, leert die App diese Listen und sagt es. Danach meldest du dich neu an. Die Rückfrage nennt, wo deine Fotos und Clips liegen: in der Komplettsicherung oder im Medienpaket. Kommt die Sicherung von einem anderen Gerät, ist danach die NAS-Kopie aus, bis du sie wieder einschaltest.
- **Nach einem Update:** Beim ersten Start einer neuen Fassung sichert die App den Stand vorher als `before-update-…` (ebenfalls „Stand vorher“; höchstens zwei, längstens 90 Tage). Macht die neue Fassung Probleme, gehst du den Rückweg aus dem Heft „Installation und Einrichtung“, Kapitel 19 (Linux: `install.sh --rollback --yes`, Windows: Startmenü-Eintrag „Layerholm Vorige Fassung wiederherstellen“). Spiel nicht von Hand die vorige Fassung ein und diesen Stand zurück: Die ältere Fassung kennt die neuen Namen nicht. Nach dem Rückweg wählst du beim ersten Drucker die Steckdose neu. API-Schlüssel mit `lh_` gelten in einer älteren Fassung nicht.
- **Kopie auf Netzlaufwerk / NAS** (einschaltbar): jede nächtliche Sicherung zusätzlich außerhalb des Containers. Den eigenen Sicherungsordner lehnt die App als Ziel ab. Scheitert eine Sicherung, kommt eine Meldung.
- **Belegarchiv** (Funktion, Standard aus): jeder Beleg als PDF/XRechnung und die Kundendaten als CSV auf dem NAS (Abschnitt „Belegarchiv auf dem NAS“ bei den Rechnungen).
- Für Sicherung und Aufbewahrung (Rechnungen in der Regel 8, Bücher 10 Jahre) bist du selbst verantwortlich, die App hilft nur dabei.

<!--{/div}-->

<!--{div}-->

### Papierkorb

- Gelöschte Rollen, Eingänge, Drucke, Lagerorte, Einträge … bleiben 30 Tage unter <span class="ui">Mehr › Selten gebraucht › Papierkorb</span>.
- Direkt nach dem Löschen gibt es unten kurz *Rückgängig*.
- Endgültig löschen und den Papierkorb leeren kann nur ein Admin. Spielst du eine ältere Sicherung zurück, steht das, was du danach zurückgeholt hattest, wieder im Papierkorb.

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Speicherplatz:** Die App achtet selbst darauf, dass die Platte nicht vollläuft. Wird es knapp, kommt eine Meldung, und die App räumt alte Druckdateien und das Archiv auf; ist sie fast voll, speichert sie keine neuen Dateien und Fotos mehr, bucht Drucke aber weiter und räumt in dieser Reihenfolge: Zwischendateien, frühere Stände des Tages, ältere „Stand vorher“, ältere Medienpakete und Nachtsicherungen (die neuesten und ein gerade zurückgespieltes Paket bleiben), zuletzt Kamerafotos, die älter als 180 Tage sind (die Vorschaubilder bleiben). Übersicht unter <span class="ui">Einstellungen › Speicherplatz</span>. Ist es knapp, zeigt das auch *Mehr › Status & Updates*. Die App prüft stündlich. Druckdateien, die seit mehr als 30 Tagen im Archiv liegen, nimmt sie aus dem Druckordner; das Archiv hält sie unter 2000 MB und löscht die ältesten zuerst. Unter 1000 MB frei (*Warnen ab*) meldet sie sich. Unter 300 MB (*Mindestens frei halten*) nimmt sie keine neuen Druckdateien, Uploads, Fotos, Archivkopien und Sicherungen mehr an. Die Datenbank löscht sie nie. Alle drei Werte stellst du dort ein.
<!--{/div}-->

<!--{div .tip tight}-->
**Datenbank beschädigt?** Ist sie beim Start kaputt (z. B. nach einem Stromausfall), legt die App die Datei als `layerholm.corrupt-<Zeit>.db` beiseite, gelöscht wird nichts. Die App startet leer mit der Einrichtungsseite. **Lege dort kein neues Konto an.** Wähle *Daten einspielen* und die neueste Sicherung (oder *Aus Sicherung auf dem NAS wiederherstellen*), danach meldest du dich mit dem bisherigen Konto an. Die beiseitegelegte Datei können Fachleute notfalls noch auslesen.
<!--{/div}-->

<!--{div .tip tight}-->
**Installation, Systemanforderungen, Update und alle Einstellungen im Detail** stehen im Heft „Installation und Einrichtung“: vom Container über Drucker, Netzlaufwerk, Telegram, KI und Steckdosen bis zur Fehlersuche.
<!--{/div}-->

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-set-backup.jpg" alt="Bildschirmfoto (PC): Einstellungen › Datensicherung &amp; Export" style="max-height:130mm"><figcaption><span class="chip">PC</span>Einstellungen › Datensicherung &amp; Export</figcaption></figure>

<!--{/div}-->

### Aufräumen mit Auswahl

- Unter *Einstellungen › Speicherplatz* gibt es je Art eine Liste mit Häkchen und dem Filter „älter als …“: Zeitraffer, Fotos, Druckarchiv, Druckdateien, Warteschlange und Sicherungen.
- Gelöscht wird nur, was du wählst, und erst nach einer Rückfrage. Jede Löschung steht im Protokoll.
- Belege, Rechnungen und Wunsch-Fotos lassen sich hier nicht wählen. Die neuesten drei Nachtsicherungen, der neueste „Stand vorher“ und das neueste Medienpaket bleiben immer.

### Sicherung prüfen

- Einmal pro Woche spielt die App die neueste nächtliche Sicherung in eine Kopie ein, öffnet sie nur lesend und prüft: Datei heil, die wichtigsten Tabellen da, Zahlen plausibel gegenüber dem laufenden Stand. Bei verschlüsselten Sicherungen prüft sie ohne Passwort nur den Aufbau des Pakets.
- Ist sie kaputt, kommt eine Meldung (Benachrichtigungsart „Sicherung fehlgeschlagen oder beschädigt“) und sofort eine neue Sicherung, die ebenfalls geprüft wird. Ältere Sicherungen bleiben erhalten.
- Ergebnis und Knopf **Jetzt prüfen** unter *Einstellungen › Datensicherung &amp; Export*.

### Beispieldaten

*Einstellungen › Datensicherung &amp; Export › Beispieldaten*, im Einrichtungsassistenten und auf der leeren Lagerseite: **🧪 Beispieldaten laden**. Layerholm legt erfundene Daten an: drei Drucker als Attrappen (ohne Adresse, ohne Verbindung), Rollen, Drucke, Projekte, Kunden, Kosten und drei Druckwünsche. Die meisten Einträge sind als Beispiel markiert. *Beispieldaten entfernen* findet alle. Stellst du zu einem Beispielprojekt eine Rechnung, ein Angebot oder eine Mahnung, steht darauf „Beispiel, keine echte Rechnung“: in der Ansicht, im Druck, im PDF, in der E-Rechnung und in der E-Mail. Ein Beispiel-Eintrag aus dem Papierkorb bleibt ein Beispiel.

- **Eigene Daten bleiben unberührt.** Hast du schon eigene Rollen, Drucke, Projekte, Kunden oder Wünsche, fragt Layerholm vorher nach.
- **Ein Klick entfernt alles.** *Beispieldaten entfernen* löscht genau die Beispiele und stellt die Einstellungen zurück, die das Laden geändert hat.

### Import

*Einstellungen › Datensicherung &amp; Export › Import*: oben wählen, **was** importiert wird, **Rollen**, **Kosten / Ausgaben**, **Drucker** oder **Drucke (Historie)**. Dann eine Datei wählen (Excel, CSV oder JSON). Du siehst eine Vorschau und ordnest die Spalten zu. Bei CSV darf das Trennzeichen Semikolon, Komma oder Tabulator sein. Eine Spalte *Anzahl* mit 3 legt drei Rollen an. Den letzten Import kannst du zurücknehmen; dabei bleiben Einträge, die du schon benutzt hast. Projekte und Lagerorte, die er angelegt hat, verschwinden mit, wenn nichts anderes daran hängt.

**Umzug aus einer anderen App (Rollen):**
- **Spoolman, Datei:** Exportiere die Rollen in Spoolman als CSV oder JSON und wähle die Datei hier. Layerholm übernimmt Hersteller, Material, Farbe, Farbcode, Rollengewicht, Restgewicht, Preis, Lagerort und Kaufdatum. Düsen- und Betttemperatur des Filaments landen als Sorte im Steckbrief.
- **Spoolman, Adresse:** Tippe auf *Aus Spoolman …* und gib die Adresse deines Spoolman-Servers ein, zum Beispiel `http://192.168.178.60:7912`. Layerholm liest nur und ändert nichts in Spoolman. Die Adresse muss in deinem Heimnetz liegen, Weiterleitungen folgt Layerholm nicht.
- **Bambuddy:** Exportiere die Spulen in Bambuddy als CSV und wähle die Datei hier. Layerholm erkennt sie an den Spalten `material` und `label_weight` und mindestens einer von `brand`, `color_name`, `weight_used` oder `cost_per_kg`. `brand` wird zum Hersteller, `material` und `subtype` zum Material. Aus `weight_used` rechnet Layerholm das Restgewicht, aus `cost_per_kg` den Preis je Rolle.
- **Eigene Tabelle:** Excel oder CSV mit Spaltenzuordnung.
- **Eigene Exporte:** Lager, Kosten und Drucke liest Layerholm wieder ein. Was du schon hast, zählt als Dublette. Die Reihenfolge ist egal: Die Zeilen für Rollen aus dem Lager (zum Beispiel „Shop: 3 Rollen“) legt der Kosten-Import nicht an, denn die Datei „Lager“ bringt den Preis jeder Rolle mit. Liest du nur die Kosten ein, nimm den Haken bei *Rollen-Zeilen aus dem Lager auslassen* weg. Hast du solche Zeilen schon in den Kosten und liest danach das Lager ein, warnt die Vorschau mit dem Betrag. Die Tabellen aus *Alles als ZIP* liest Layerholm nicht wieder ein.

Die Vorschau zeigt, wie viele Zeilen neu sind und welche **Dubletten** es schon gibt. Dubletten lässt Layerholm aus. Möchtest du sie trotzdem anlegen, nimm den Haken weg. Eine Datei darf höchstens 20 MB und 5000 Zeilen haben. Hast du mehr Zeilen, teile die Datei: Jeder Teil bekommt die Überschriftzeile und höchstens 5000 Zeilen darunter. Lies die Teile nacheinander ein. *Letzten Import zurücknehmen* nimmt nur den letzten Teil zurück. Für den Umzug aller Daten nimmst du eine Sicherung (Umzugspaket). Beginnt eine Zelle mit `=`, `+`, `-` oder `@`, lässt Layerholm dieses Zeichen weg. So führt Excel nie eine Formel aus.

- **Vorlage herunterladen** liefert je Art eine Beispieldatei mit allen Spalten (CSV, mit Excel zu öffnen). Ausfüllen, als CSV speichern (am besten „CSV UTF-8“), wieder einlesen. Steht in einer Datumsspalte kein gültiges Datum, nennen Vorschau und Ergebnis Zeile und Wert. Kosten und Drucke überspringt die App dann: Datei berichtigen und noch einmal einlesen, schon übernommene Zeilen kommen nicht doppelt an. Bei Rollen und Druckern bleibt das Feld leer. Ein leeres Datum wird bei Kosten, Drucken und Rollen aus anderen Programmen das heutige. Bei Druckern und in deinem eigenen Rollen-Export aus Layerholm bleibt es leer. Pflicht sind bei Rollen Hersteller und Material, bei Kosten die Beschreibung, bei Druckern und Drucken der Name.
- Reihenfolge beim Umstieg: erst **Drucker**, dann Kosten und Drucke. Sie ordnen sich über den Druckernamen zu.
- Drucke aus der Historie buchen nichts von Rollen ab; sie zählen für Auswertungen und Jahresrückblick. Dauer als 3:30 oder 3,5 (Stunden).

### Alles als ZIP exportieren

*Einstellungen › Datensicherung &amp; Export* › **⬇ Alles als ZIP (Excel + CSV)** (nur Admins): eine Excel-Mappe mit einem Blatt je Bereich und dieselben Daten als CSV (Semikolon, UTF-8), dazu eine LIESMICH.txt. Ohne Zugangsdaten, Benutzer, Fotos und Druckdateien. Darunter lädst du einzelne Listen als CSV, etwa *Lager*. Dort steht der Status auf Deutsch (Neu, Angebrochen, Verbraucht). Zum Wiederherstellen ist die Datensicherung da, nicht der Export.

<!--{/section}-->

<!--{section .kap #k25}-->

<!--{div .keep}-->

## 25. Hilfe in der App und häufige Fragen

<!--{.lead}-->
In der App gibt es eine eigene Hilfe: Oben rechts öffnet der Knopf **?** die Erklärung zur Seite, auf der du gerade bist. Tippst du dort auf einen Link, landest du an der Stelle, und die App hebt sie kurz hervor. Gibt es sie bei dir nicht, steht da, warum und wie du hinkommst. Unter *Mehr › Hilfe* (oder über das Suchfeld oben auf *Mehr*) suchst du in den häufigen Fragen, einer Kurzfassung dieses Handbuchs und allen Seiten der App. Dieses Handbuch und die anderen Hefte liegen als PDF unter *Mehr › Selten gebraucht › Handbuch &amp; PDFs*.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-help.jpg" alt="Bildschirmfoto (PC): Hilfe mit häufigen Fragen nach Themen"><figcaption><span class="chip">PC</span>Hilfe mit häufigen Fragen nach Themen</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-help.jpg" alt="Bildschirmfoto (Handy): Hilfe &amp; FAQ"><figcaption><span class="chip m">Handy</span>Hilfe &amp; FAQ</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .faqcols}-->

<div class="faq"><b class="q">Muss ich für jeden Druck etwas in der App machen?</b><p>Nein. Ist der Drucker verbunden, bucht die App Filament, Zeit und Strom selbst; du bewertest den Druck, auf Wunsch per Telegram-Knopf. → Kapitel 9</p></div>

<div class="faq"><b class="q">Kann die App Drucke starten oder abbrechen?</b><p>Von sich aus nicht. Abbrechen geht mit der „Live-Steuerung“, mit Rückfrage. Starten geht über das Senden aus der Warteschlange, dafür schaltest du „Datei an Bambu senden und starten“ oder „Datei direkt an Klipper, OctoPrint, PrusaLink senden“ ein, auf eigene Gefahr; erst wenn du das freie Bett bestätigst, startet der Druck. → Kapitel 7 und 10</p></div>

<div class="faq"><b class="q">Wie bekomme ich die App aufs Handy?</b><p>Adresse im Browser öffnen, dann „Zum Startbildschirm hinzufügen“ (Android: Menü ⋮, iPhone: Teilen-Symbol). → Kapitel 1</p></div>

<div class="faq"><b class="q">Ich brauche nur das Filamentlager, geht das?</b><p>Ja. „Nur für mich“ wählen und unter <b>Einstellungen › Funktionen</b> abschalten, was du nicht brauchst; die Daten bleiben. → Kapitel 3</p></div>

<div class="faq"><b class="q">Was dürfen die verschiedenen Benutzer?</b><p><b>Admin</b> alles; <b>Werkstatt</b> Lager, Drucke, Einkauf, aber keine Einstellungen, kein Storno und keine Gutschrift (E-Mail-Adressen von Kunden ändert nur ein Admin); <b>Nur ansehen</b> sieht Lager, Drucker und Drucke, aber keine Kunden, Rechnungen und Kalkulation. Gäste haben kein Konto in der App, sie laufen über den Gast-Zugang. → Kapitel 2</p></div>

<div class="faq"><b class="q">Der Drucker verbindet sich nicht („lehnt ab“).</b><p>IP, Seriennummer und LAN-Zugangscode prüfen. Je nach Firmware muss zusätzlich der Entwicklermodus an sein. Dann gehen Bambu-Cloud und Bambu Handy nicht mehr. → Heft „Installation und Einrichtung“, Kapitel 7</p></div>

<div class="faq"><b class="q">„Das wurde gerade schon gebucht …“, was jetzt?</b><p>Die App hat einen Doppelklick erkannt: Dieselbe Eingabe kam beim Druck erfassen oder unter Ware einbuchen binnen weniger Sekunden zweimal an. Es wird nichts doppelt gebucht; sieh erst im Verlauf oder in der Liste nach, bevor du es noch einmal abschickst. → Kapitel 9</p></div>

<div class="faq"><b class="q">Ein Druck wurde nicht automatisch gebucht.</b><p>Unter <b>Drucker › Druck erfassen</b> (oben, „Vom Drucker“) steht der Druck mit dem Grund, z. B. keine passende Rolle eingetragen; ein Knopf führt oft direkt zur Lösung. → Kapitel 9</p></div>

<div class="faq"><b class="q">Geht das auch mit Druckern anderer Hersteller?</b><p>Ja, über Klipper (Moonraker), OctoPrint, PrusaLink und, in der Testphase, Creality K1/K2. Drucker ohne Netzwerk trägst du von Hand ein. → Kapitel 7</p></div>

<div class="faq"><b class="q">Wie tausche ich eine Rolle im AMS?</b><p>Im Reiter <b>AMS/CFS</b> (bei reinen Bambu-Druckern heißt er <b>AMS</b>) die Rolle antippen › <b>Rolle wechseln</b>; die App fragt, ob die alte zurück ins Lager kommt. → Kapitel 8</p></div>

<div class="faq"><b class="q">Warum stimmt der Rest einer Rolle nicht?</b><p>Am genauesten ist <b>Wiegen</b> auf der Rollenkarte. Stimmt das Leergewicht der Spule nicht, trägst du es unter <i>Bearbeiten › Leerspule (g)</i> ein. → Kapitel 5</p></div>

<div class="faq"><b class="q">Wie kommt ein Freund an ein Gast-Konto?</b><p>Über den Gast-Zugang: Unter <b>Mehr › Gäste</b> eine Einladung anlegen und den Link schicken. Ohne Gast-Zugang erklärt dir die Seite, wie du ihn einschaltest. → Kapitel 14</p></div>

<div class="faq"><b class="q">Wie setzen sich die Druckkosten zusammen?</b><p>Filament (Preis je Gramm) + Strom (gemessen oder Druckzeit × Watt × Strompreis) + Verschleiß (Anschaffung ÷ Lebensdauer) + Verbrauchsmaterial je Stunde, dazu Kleinteile und ein Fehldruck-Aufschlag, wenn eingestellt. → Kapitel 15 und 19</p></div>

<div class="faq"><b class="q">Ich habe aus Versehen etwas gelöscht.</b><p>Direkt danach gibt es kurz <b>Rückgängig</b>, danach 30 Tage den <b>Papierkorb</b> (Mehr › Selten gebraucht › Papierkorb). → Kapitel 24</p></div>

<div class="faq"><b class="q">Wie sichere ich meine Daten?</b><p>Die App sichert jede Nacht und behält die Sicherungen nach Stufen. Am sichersten zusätzlich die Kopie aufs NAS oder die Komplettsicherung einschalten. → Kapitel 24</p></div>

<div class="faq"><b class="q">Kann ich von unterwegs zugreifen?</b><p>Ja, am einfachsten per VPN ins Heimnetz (z. B. WireGuard an der FRITZ!Box oder Tailscale). Unter Docker und im Add-on nur so. Sonst offen im Internet nur mit HTTPS und Zwei-Faktor-Anmeldung. → Heft „Installation und Einrichtung“, Kapitel 11</p></div>

<div class="faq"><b class="q">Welche Daten gehen an eine Cloud-KI?</b><p>Nur, wenn du unter <b>Einstellungen › KI</b> einen Cloud-Anbieter wählst, und nur, was sie braucht. Bei Bestellmails und Kaufbelegen schwärzt die App vorher Namen, Anschrift, E-Mail, Telefon und IBAN (nicht in jedem Fall sicher, Kaufbelege auf Wunsch auch ungeschwärzt). Beim Etikett-Foto geht das Bild hinaus, bei Telegram-Fragen Bestand, Drucker, Einkaufszettel und Ausgaben. Mit Ollama bleibt alles zu Hause. → Kapitel 22</p></div>

<div class="faq"><b class="q">Darf ich Layerholm weitergeben oder verkaufen?</b><p>Layerholm steht unter der MIT-Lizenz. Du darfst es nutzen, ändern, weitergeben und verkaufen, privat, im Verein und im Gewerbe. Der Lizenzhinweis muss erhalten bleiben, und es gibt keine Gewähr. Verbindlich ist der Lizenztext (Datei LICENSE).</p></div>

<div class="faq"><b class="q">Sendet Layerholm Daten an die Entwickler?</b><p>Nein. Eine neue Installation verbindet sich von selbst nur mit GitHub und fragt nach neuen Versionen (ab Werk an, zweimal am Tag, abschaltbar). Alles Weitere kommt erst mit dem, was du nutzt:</p><ul><li><b>Filament-Datenbank und Bambu-Fehlertexte:</b> sobald du Rollen anlegst oder suchst bzw. ein Bambu-Drucker eingetragen ist, danach etwa wöchentlich.</li><li><b>Preisprüfung:</b> Hat ein Eintrag im Einkaufszettel einen Shop-Link, fragt die App den Shop von selbst (ab Werk höchstens alle 6 Stunden, abschaltbar). DuckDuckGo fragt sie erst, wenn du nach weiteren Shops suchst.</li><li><b>TigerTag-Liste, Virensignaturen, Benachrichtigungen, Cloud-KI:</b> wenn du die jeweilige Funktion nutzt.</li><li><b>Shelly Cloud:</b> nur, wenn du alte Stromdaten übernimmst.</li><li><b>Links, die du antippst</b> (Lösung bei Druckerfehlern, Sendungsverfolgung, MakerWorld, WhatsApp): Dein Browser öffnet sie, und was im Link steht, geht mit. Bei WhatsApp ist das der Einladungslink.</li></ul></div>

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k26}-->

<!--{div .keep}-->

## 26. Waage selbst bauen

<!--{.lead}-->
Eine selbstgebaute Waage für Rollen bis 1 kg wiegt die Rolle, liest den NFC-Chip und schickt beides an Layerholm. Die App zieht die Leerspule ab und zeigt Rolle und Rest auf dem Display der Waage. Alle Unterlagen stehen in der App: Bauanleitung mit Kauflinks und Stückliste, Lötplan, Firmware und die Druckteile als 3MF und STL.

**Wo:** Öffne <span class="ui">Mehr › Selten gebraucht › Waage selbst bauen</span> oder <span class="ui">Einstellungen › Waage selbst bauen</span>. Der Bereich ist da, auch wenn die Funktion Waage noch aus ist, denn du baust die Waage ja vorher. Oben steht der ehrliche Stand, darunter laden die Knöpfe die vier Druckteile (3MF druckfertig, STL in Einbaulage), den Lötplan und die Firmware. Stückliste, Bauschritte und Prüfwerte liest du darunter direkt in der App. Alle angemeldeten Konten sehen den Bereich, auch „Nur ansehen“. Die Datei <b>secrets.yaml</b> liefert die App nie aus: Du kopierst die Vorlage <b>secrets.example.yaml</b> und füllst sie selbst. Fehlen die Dateien in deiner Installation (zum Beispiel bei einem Docker-Bau aus dem Klon), führt ein Knopf zum Ordner <b>scale/</b> im Repository.

<!--{div .tip .warn tight}-->
**Stand:** Die Waage läuft beim Entwickler. Die Nachbau-Fassung mit dem geschraubten Abdeckring ist noch nicht gedruckt und an keinem echten Gerät erprobt.
<!--{/div}-->

<!--{div .pair .solo}-->

<figure class="desk"><img src="../scale/images/h2-v3-1-overview.png" alt="Die fertige Waage als CAD-Render, kein Foto"><figcaption><span class="chip">Render</span>Die fertige Waage als CAD-Render, kein Foto</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Das brauchst du

- ESP32-Display 2,8 Zoll mit Touch (Elegoo E32R28T)
- Wägezelle 10 kg mit HX711-Verstärker
- NFC-Modul PN532 und NTAG215-Aufkleber, einer je Rolle
- Dupont-Kabel, dünne Litze, Schrumpfschlauch, Lötkolben, Multimeter
- Schrauben M3 und M4 oder M5 sowie vier Gummifüße. Die genaue Liste steht in **BUILD.md**.
- Die vier Druckteile aus **scale/printed-parts**

<!--{div .tip .warn tight}-->
**Schrauben von unten:** Die Köpfe der sechs M3-Schrauben im Boden dürfen höchstens 2,5 mm hoch sein, sonst steht die Waage auf den Schrauben statt auf den Füßen. Linsenkopf nach ISO 7380 passt. Zylinderkopf nach DIN 912 passt nicht.
<!--{/div}-->

### Netzteil

Nimm ein USB-A-Ladegerät mit einem Kabel von A auf C und einem geraden Stecker. Ein reines USB-C-Ladegerät mit C-auf-C-Kabel kann dazu führen, dass das Display dunkel bleibt.

### Firmware flashen

1. ESPHome ab Version 2025.5 installieren. Lade die Firmware-Dateien aus der App herunter und leg sie in einen Ordner (im Repository ist es **scale/firmware**).
1. **secrets.example.yaml** als **secrets.yaml** kopieren und mit WLAN-Daten, Adresse deiner App und Geräteschlüssel füllen. Denke dir dazu ein Passwort für das eigene WLAN der Waage (mindestens 8 Zeichen) und eines für Updates aus. Die Datei bleibt bei dir.
1. Die Waage einmal per USB anschließen und `esphome run layerholm-scale.yaml` ausführen. Spätere Updates gehen per WLAN.

<!--{div .tip .warn tight}-->
**Stand der Firmware:** Die Firmware 2.7 wiegt und bucht an der echten Waage, das ist geprüft. Mit Firmware 2.8 wiegt der Entwickler dort Rollen ohne Chip über *Mit Waage wiegen*. Das Wiegen mit Chip ist mit 2.8 noch **ungeprüft**.
<!--{/div}-->

### Mit der App verbinden

1. <span class="ui">Einstellungen › Funktionen › Waage</span> einschalten. Willst du Rollen am Display wählen, Leerspulen wählen und Messungen an der Waage buchen, setz unter <span class="ui">Einstellungen › Waage</span> auch den Haken *Erweiterte Waage (Stufe 2)*.
1. Mit der erweiterten Waage kannst du einen unbekannten Chip oder Deckel an der Waage zuordnen: Wähle am Display die Rolle und lass den Chip oder Deckel aufliegen. Gehört er noch zu keiner Rolle, ordnet die App ihn dieser Rolle zu, mit denselben Prüfungen wie bei *Deckel zuordnen* in der App. Gehört er schon einer anderen Rolle, hängt die App nichts um, und die Waage zeigt „gehört zu …“.
1. Den **Schlüssel für die Waage** aus <span class="ui">Einstellungen › Waage</span> in **secrets.yaml** eintragen. Bei `app_url` steht die Adresse der App plus `/api/scale`.
1. Am Gerät kalibrieren: ein bekanntes Gewicht auflegen. Danach erscheint jede Messung einer erkannten oder gewählten Rolle unter *Letzte Messungen*. Mit *Übernehmen* buchst du sie, oder die App bucht sofort, wenn *Rest sofort übernehmen* angehakt ist. Einen beschriebenen NFC-Aufkleber erkennt die App an seinem Link, auch ohne Zuordnung.

**Erweiterte Waage:** Die Waage bucht ihre eigene Messung der letzten 10 Minuten, bietet bei unbekannter Leerspule Gewichte zur Auswahl an und zeigt den Verbrauch seit der letzten Messung. Messungen ohne Rolle protokolliert die App dann nicht. Zuordnungen und Buchungen stehen im Änderungsprotokoll als „Waage hat … zugeordnet“ und „Waage hat … gebucht“. Mit ihrem Schlüssel kommt die Waage nicht an Kunden, Einstellungen, das übrige Lager oder Adressen. Belegt ist an einer echten Waage davon nur das Blättern durch die Rollen (Firmware 2.6); den Rest hat noch niemand dort geprüft.

Unplausible Messungen bucht die App nicht und die Waage zeigt „nicht gebucht“: mehr als 110 % des Nenngewichts oder mehr als 30 g unter dem Leergewicht (dann fehlt die Spule). Mit *Eigener Schlüssel für den Chip-Leser* (<span class="ui">Einstellungen › Waage</span>, ab Werk aus) bekommt der Chip-Leser einen zweiten Schlüssel und kann nur noch Chips lesen.

**Mit Waage wiegen:** Im AMS-Menü einer Rolle tippst du auf *Mit Waage wiegen* und legst die Rolle auf (Haken *Rest mit Waage wiegen*, ab Werk an). Die App zeigt den Rest und speichert ihn erst, wenn du bestätigst, auch bei eingeschaltetem *Rest sofort übernehmen*. Eine Rolle ohne Chip oder Deckel kommt ab Firmware 2.8 von selbst an, auch wenn sie schon auf der Waage liegt. Die erweiterte Waage brauchst du dafür nicht. An der Waage des Entwicklers läuft das so. Mit der erweiterten Waage kannst du außerdem <i>Lager-Wiegen</i> einschalten: Nach „Zurück ins Lager“ fragt die App, ob du die Rolle gleich wiegst. Die Waage wartet dann 15 Minuten auf genau diese Rolle, die App trägt das Gewicht ein, und die Waage zeigt den Lagerort.

Den Knopf *Mit Waage wiegen* siehst du erst, wenn die Funktion Waage an ist und sich eine Waage gemeldet hat; bei mehreren wählst du eine. Kommt in 2 Minuten kein Gewicht oder tippst du auf *Abbrechen*, speichert die App nichts. Mit Firmware vor 2.8 tippst du an der Waage auf *Rolle wählen* und wählst dieselbe Rolle; dafür muss die erweiterte Waage an sein. Liegt der Deckel oder Chip einer anderen Rolle auf der Waage, zählt er: Die App meldet „Deckel gehört zu …, ich buche auf Rolle …“ und bucht erst nach deiner Bestätigung. Fehlt das Leergewicht oder ist das Gewicht unplausibel, speichert sie nichts. Eine offene Marke „bitte wiegen“ verschwindet, sobald der neue Rest höher ist als der alte. Mehrere Waagen unterscheidet die App am Namen, ohne Namen heißen sie „Waage“; an echter Waage ungeprüft, denn die Firmware sendet noch keinen Namen. Die Rolle *Nur ansehen* kann das Wiegen weder starten noch speichern.

<!--{.small}-->
Ab Firmware 2.5 blättert die Waage durch alle Rollen: erst die angebrochenen (die zuletzt gewogene oben), dann die neuen, höchstens acht je Seite. Die Firmware 2.6 macht die Pfeile größer, lässt sie beim Drücken reagieren („Lade …“) und schreibt lange Rollennamen auf zwei Zeilen. Sie läuft auf der Waage des Entwicklers. Auf einer nachgebauten Waage hat sie noch niemand erprobt, Anzeige und Touch gelten dort als ungeprüft.

<!--{/section}-->

<!--{section .kap #k27}-->

<!--{div .keep}-->

## 27. Notfall: Datenpanne

<!--{.lead}-->
Du vermutest, dass jemand Unbefugtes über den Gast-Zugang an Daten gekommen ist, oder die App hat eine Sicherheitsmeldung geschickt. Hier steht, was du in welcher Reihenfolge tust. Das ist eine Gedächtnisstütze und keine Rechtsberatung.

<!--{/div}-->

<!--{div .tip .warn tight}-->
**Stand:** Der Notfall-Knopf und die Sicherheitsmeldungen sind nur mit Attrappen und gegen einen lokalen Gast-Zugang getestet, nicht mit echtem Router, Proxmox und Gästen. Probiere den Knopf vorher einmal aus.
<!--{/div}-->

### Woran du es merkst

Unter <span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail</span> gibt es die Meldungsart **Gast-Zugang: Sicherheit**. Sie ist ab Werk an und kommt auch in der Ruhezeit und zusätzlich per E-Mail, wenn du das dort so eingestellt hast. Sie meldet höchstens einmal je Art und Stunde und nennt weder Namen noch Adressen. Auslöser:

- Die Anmeldebremse des Gast-Zugangs greift öfter als vorher, oder ein Gast-Konto wird durch Fehlversuche gesperrt.
- Der Gast-Zugang findet Schadsoftware in einer hochgeladenen Datei oder der Virenscan fällt aus.
- Ein Gast-Konto ruft mehr als 600 Mal in einer Stunde etwas ab. Eine offene Seite fragt etwa 120 Mal je Stunde nach, 600 schafft nur ein Skript.
- Der Selbsttest des Gast-Zugangs stellt fest, dass er Daten der App lesen könnte.
- Die Programmdateien des Gast-Zugangs haben sich geändert, ohne dass die Version wechselte.

<!--{.small}-->
Die Meldungen zeigen Auffälligkeiten. Sie beweisen keinen Einbruch, und ein Einbruch, der nichts davon auslöst, bleibt unsichtbar.

### Schritt 1: Gast-Zugang sperren

1. Öffne <span class="ui">Mehr › Gäste</span> und dort den Bereich **Notfall: Datenpanne**. Er ist nur für Admins sichtbar.
1. Tippe **Gast-Zugang sperren** und bestätige die Frage auf der Seite.
1. Die App beendet alle Gast-Sitzungen, stellt „Zugang von außen“ aus und macht offene Einladungen ungültig. Der Gast-Zugang zeigt jedem „Vorübergehend geschlossen“, auch im Heimnetz. Die Sperre bleibt über Neustarts bestehen und geht an den Gast-Zugang, sobald beide wieder reden. Der Gast-Zugang öffnet sich nie von selbst.
1. Schließe zusätzlich im **Router die Portfreigabe für Port 443**. So ist der Gast-Zugang von außen zu, auch wenn er selbst nicht antwortet.

### Schritt 2: Nichts löschen, Spuren sichern

Lösche keine Gäste, spiele den Gast-Zugang nicht neu ein und räume nichts auf, bevor du gesichert hast:

- Mache einen Screenshot der Seite <span class="ui">Mehr › Gäste</span> mit der Gästeliste und dem Bereich Notfall.
- Sichere das Protokoll des Gast-Zugangs. Im Container des Gast-Zugangs (`journalctl` liest das Systemprotokoll): `journalctl -u layerholm-gateway --no-pager --since "7 days ago" > pforte-protokoll.txt`
- Sichere den ganzen Container des Gast-Zugangs. Auf dem Proxmox-Host (`vzdump` ist die Sicherung von Proxmox): `vzdump NUMMER --mode snapshot --compress zstd --storage NAME`. Ersetze `NUMMER` durch die Nummer deines Containers für den Gast-Zugang und `NAME` durch deinen Speicher.
- Kopiere die Dateien an einen Ort, auf den der Gast-Zugang keinen Zugriff hat.

### Schritt 3: Umfang klären

- Welche Daten liegen im Gast-Zugang? Gast-Konten mit Name und Kennwort-Prüfwert, Druckwünsche, Nachrichten, Fotos und hochgeladene Dateien, außerdem IP-Adressen im Anmeldeprotokoll, Zwei-Faktor-Geheimnisse und Ersatzcodes, Sitzungen und Einladungen.
- Seit wann und bis wann war der Gast-Zugang offen, und war „Zugang von außen“ an? Welche Gäste sind betroffen, und welche Daten von ihnen? Lies dazu das gesicherte Protokoll.
- Notiere, wann du es bemerkt hast. Davon hängen Fristen ab.

### Schritt 4: Gäste informieren

Im Bereich **Notfall: Datenpanne** steht eine Textvorlage mit **Text kopieren**-Knopf. Fülle die Stellen in eckigen Klammern aus: was passiert ist, welche Daten betroffen sind, seit wann. Die Vorlage nennt den Gästen auch ihre Schritte: Kennwort ändern, Zwei-Faktor-Anmeldung neu einrichten, gleiche Kennwörter anderswo ebenfalls ändern.

### Schritt 5: Meldepflicht prüfen

Nutzt du den Gast-Zugang nur privat, gilt meist keine Meldepflicht an die Behörde. Nutzt du ihn für **Kunden** und besteht ein Risiko für sie, musst du die Datenpanne in der Regel **innerhalb von 72 Stunden** nach Bekanntwerden der zuständigen Datenschutz-Aufsichtsbehörde melden. Ob das bei dir so ist, klärst du bei der Behörde deines Bundeslands oder bei einer Beratung.

<!--{div .together}-->

### Schritt 6: Ursache beheben und Sperre aufheben

1. Behebe die Ursache: Kennwörter ändern, Gast-Zugang und App aktualisieren, betroffene Konten löschen. Neu einladen geht erst, nachdem du die Sperre aufgehoben hast.
1. Tippe im Bereich Notfall auf **Sperre aufheben**. Das hebt nur die Sperre auf: „Zugang von außen“ bleibt aus, offene Einladungen bleiben ungültig.
1. Wähle unter <span class="ui">Mehr › Gäste</span> „Zugang von außen“ neu, öffne danach den Router und lade Gäste neu ein.

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #devices}-->

<!--{div .keep}-->

## Anhang. Geräte im Überblick

<!--{.lead}-->
Zum Wiedererkennen: welche Drucker und Mehrfarb-Einheiten Layerholm mitliest. Die Zeichnungen sind vereinfacht und nicht maßstäblich. Das echte Gerät sieht je nach Modell anders aus.

<!--{/div}-->

### Drucker

<!--{div .devs}-->

<figure class="dev"><img src="../booklets/images/devices/box.svg" alt="Bambu Lab, geschlossen: X1C, X1E, P1S, P2S, X2D, direkt angebunden"><figcaption><b>Bambu Lab, geschlossen</b>X1C, X1E, P1S, P2S, X2D, direkt angebunden</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/h2d.svg" alt="Bambu Lab H2D / H2S / H2C: Großer Bauraum; H2D mit zwei Düsen, H2C mit Düsenwechsler"><figcaption><b>Bambu Lab H2D / H2S / H2C</b>Großer Bauraum; H2D mit zwei Düsen, H2C mit Düsenwechsler</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/a1.svg" alt="Bambu Lab A1 / A2L: Offen, das Bett fährt vor und zurück"><figcaption><b>Bambu Lab A1 / A2L</b>Offen, das Bett fährt vor und zurück</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/a1mini.svg" alt="Bambu Lab A1 mini: Klein, Ausleger von einer Seite"><figcaption><b>Bambu Lab A1 mini</b>Klein, Ausleger von einer Seite</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/prusa.svg" alt="Prusa MK4 / MK4S / MINI: Über PrusaLink"><figcaption><b>Prusa MK4 / MK4S / MINI</b>Über PrusaLink</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/prusa-xl.svg" alt="Prusa CORE One / XL: Über PrusaLink; der XL wechselt bis zu fünf Werkzeuge"><figcaption><b>Prusa CORE One / XL</b>Über PrusaLink; der XL wechselt bis zu fünf Werkzeuge</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/klipper.svg" alt="Klipper (Moonraker): Voron, Sovol, Creality mit Klipper, Mainsail oder Fluidd"><figcaption><b>Klipper (Moonraker)</b>Voron, Sovol, Creality mit Klipper, Mainsail oder Fluidd</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/octoprint.svg" alt="OctoPrint: Ältere Drucker mit Raspberry Pi daneben"><figcaption><b>OctoPrint</b>Ältere Drucker mit Raspberry Pi daneben</figcaption></figure>

<!--{/div}-->

**H3C und P3C** wechseln den ganzen Druckkopf (H3C bis zu 9 Köpfe, P3C bis zu 7). Obenauf sitzt ein großes AMS: beim H3C das AMS 3H (9 Fächer, ungerade vorn), beim P3C das AMS 3P (7 Fächer). An einem echten Gerät ist das nicht erprobt.

<!--{.small}-->
Außerdem ohne eigene Zeichnung hier: Creality K1, K2, K2 Plus und K2 Pro (Testphase), Raise3D Pro2 und Pro2 Plus (nur lesen) und Snapmaker U1 über Klipper. Hier fehlt auch der Bambu Lab P1P (offener Rahmen); die App zeichnet ihn. Der K2 ist teilweise an einem echten Gerät geprüft, die anderen hier genannten nicht (Kapitel 7).

### Mehrfarb-Einheiten (Bambu Lab)

<!--{div .devs}-->

<figure class="dev"><img src="../booklets/images/devices/ams.svg" alt="AMS: Vier Rollen, geschlossen"><figcaption><b>AMS</b>Vier Rollen, geschlossen</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/ams2pro.svg" alt="AMS 2 Pro: Vier Rollen, trocknet selbst"><figcaption><b>AMS 2 Pro</b>Vier Rollen, trocknet selbst</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/amsht.svg" alt="AMS HT: Eine Rolle, trocknet auch heiße Materialien"><figcaption><b>AMS HT</b>Eine Rolle, trocknet auch heiße Materialien</figcaption></figure>

<figure class="dev"><img src="../booklets/images/devices/amslite.svg" alt="AMS lite: Offen, vier Rollen für A1 und A1 mini; auch mit Haube (z. B. Sunlu)"><figcaption><b>AMS lite</b>Offen, vier Rollen für A1 und A1 mini; auch mit Haube (z. B. Sunlu)</figcaption></figure>

<!--{/div}-->

<!--{.small}-->
Namen und Varianten änderst du unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> (Heft „Installation und Einrichtung“, Kapitel 7).

<figure class="dev wide"><img style="height:17mm" src="../booklets/images/devices/rainbow.svg" alt="Regenbogen-Vase: Sieben Farben aus zwei AMS-Einheiten: Bei jedem Farbwechsel spült der Drucker die alte Farbe heraus, in den Wischturm und als kleine Abfallkleckse. Layerholm bucht danach jede Farbe von ihrer eigenen Rolle ab."><figcaption><b>Regenbogen-Vase</b>Sieben Farben aus zwei AMS-Einheiten: Bei jedem Farbwechsel spült der Drucker die alte Farbe heraus, in den Wischturm und als kleine Abfallkleckse. Layerholm bucht danach jede Farbe von ihrer eigenen Rolle ab.</figcaption></figure>

<!--{/section}-->