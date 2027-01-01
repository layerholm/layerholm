<!--{div .md-only}-->

# Layerholm – Handbuch

Was hier steht: So benutzt du die App, Seite für Seite mit Bildern. Was woanders steht: Die ersten Schritte in [quickstart.md](quickstart.md), Installation und Einrichtung in [setup.md](setup.md), die Kurzvorstellung in [introduction.md](introduction.md).

<!--{/div}-->

<!-- ============ TITEL ============ -->

<!--{div .cover}-->

<!--{div .kicker tight}-->
Handbuch · Stand Januar 2027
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

Zusammengehörige Seiten liegen in jedem Bereich als **Reiter oben**. Die meisten Seiten erreichst du mit zwei bis drei Tipps. Rote Zahlen zeigen, dass dort etwas zu tun ist; am Reiter *Drucker* zählt die rote Zahl die Drucke, die du noch erfassen oder bewerten musst. Steht am Reiter *Drucker* eine Zahl, die nicht rot ist, zählt sie geplante Drucke. Die Zeilen unter *Mehr* tragen dieselbe Zahl wie ihr Reiter. Bereiche, deren Funktion unter *Einstellungen › Funktionen* aus ist, verschwinden. Führt ein Link in einen ausgeblendeten Teil der Einstellungen, zeigt die App den Schalter dafür.

**Zurück:** Die Zurück-Taste (auch die Wischgeste und die Maustaste) schließt zuerst ein offenes Fenster. Hast du darin etwas eingegeben, fragt die App vorher. Das Fenster mit dem Wiederherstellungscode schließt du nur über seinen Knopf.

**Tastatur:** Die Fächer der AMS-Zeichnung und die Einträge im Kalender erreichst du mit Tab und öffnest sie mit Enter oder Leertaste.

**Eigene Leiste:** Jeder Benutzer wählt bis zu fünf Bereiche und ihre Reihenfolge (Admins unter *Einstellungen › Darstellung › Leiste unten anpassen*, alle anderen unter *Einstellungen › Mein Konto*), z. B. Projekte, Tafel, Kalender oder Rechnungen statt AMS und Modelle. Werkstatt-Konten haben ab Werk eine eigene Leiste mit Werkstatt-Tablet (wenn eingeschaltet), Tafel, Kalender, Drucker und AMS. *Mehr* bleibt immer der letzte Reiter und enthält alles Übrige; rote Zahlen von Bereichen, die nicht in der Leiste stehen, zählt *Mehr* zusammen. Die Wahl gilt für dein Konto auf allen Geräten (am PC: oben im Menü). Die Modell-Bibliothek ist ab Werk aus, dann hat die Standard-Leiste vier Bereiche plus *Mehr*. Mit Modell-Bibliothek sieht sie so aus:

<div class="tabs"><span><i>●</i>Lager</span><span><i>●</i>AMS</span><span><i>●</i>Drucker</span><span><i>●</i>Einkauf</span><span><i>●</i>Modelle</span><span><i>●</i>Mehr</span></div>

<table class="t">
    <tr><th style="width:26mm">Bereich</th><th>Was dort passiert</th></tr>
    <tr><td><b>Lager</b></td><td>Oben: <i>Rollen</i> · <i>Fertige Teile</i> (mit eingeschalteter Funktion) · <i>Kleinteile</i> · <i>Düsen &amp; Hotends</i> · <i>Druckplatten</i> · <i>Leerspulen</i> · <i>Zubehör</i>. Alle Rollen mit Rest, Ort und Zustand; Rolle antippen = alles zur Rolle.</td></tr>
    <tr><td><b>AMS</b></td><td>Was in welchem Fach steckt. Ohne Bambu-Drucker oder mit mehreren Marken steht in den Texten „Mehrfarb-Einheit“, der Reiter heißt dann <i>AMS/CFS</i>. Hast du nur Drucker mit einer Spule, heißt er <i>Fächer</i>, nur mit Creality <i>CFS</i>. <i>Live</i> zeigt, was der Drucker meldet (mit Grafik und K-Wert), <i>Liste</i> die Belegung laut App.</td></tr>
    <tr><td><b>Drucker</b></td><td>Oben: <i>Drucker</i> (live) · <i>Druck erfassen</i> (Drucke vom Drucker und selbst erfassen) · <i>Verlauf</i> · <i>Warteschlange</i> mit benötigtem Material.</td></tr>
    <tr><td><b>Einkauf</b></td><td>Oben: <i>Einkaufsliste</i> (Einkaufszettel und Wunschzettel) · <i>Unterwegs</i> (bestellt, noch nicht da) · <i>Ware einbuchen</i> · <i>Bestellmail</i>.</td></tr>
    <tr><td><b>Modelle</b></td><td>Oben: <i>Modelle</i> (Bibliothek mit 3D-Ansicht) · <i>Druckwünsche</i> · <i>Gäste</i> (nur Admins) · <i>Druckarchiv</i>.</td></tr>
    <tr><td><b>Mehr</b></td><td>Oben vier feste Knöpfe: <i>Einstellungen</i>, <i>Status &amp; Updates</i>, <i>Hilfe</i>, <i>Problem melden</i> (am PC unten in der Leiste). Darunter Zeilen in Gruppen, am PC in Spalten: <b>Heute:</b> Wartet auf dich, Startübersicht · <b>Drucken:</b> Druckwünsche, Gäste, Tafel &amp; Kalender, Wartung &amp; Reparaturen · <b>Lager:</b> Sorten &amp; Farben, Etiketten &amp; QR-Deckel, Inventur &amp; Luftfeuchte, Lager-Werkzeuge · <b>Geld:</b> Preis ausrechnen, Rechnungen &amp; Mahnungen, Kunden, Unkostenbeiträge, Auswertung · <b>Bildschirme:</b> Werkstatt-Tablet, Wandanzeige, Schmales Fenster · <b>Selten gebraucht</b> (zugeklappt): Daten übernehmen, Handbuch &amp; PDFs, Maßstab, Waage selbst bauen, Papierkorb. Du siehst nur, was eingeschaltet ist und was dein Konto darf. Kapitel 20.</td></tr>
  </table>

<!--{/div}-->

Oben rechts: **?** öffnet die Hilfe zur aktuellen Seite (mit Suche und häufigen Fragen), der **Funkwellen-Knopf** (NFC) liest NFC-/RFID-Chips (Funktion „NFC-Aufkleber“, Chrome auf Android über HTTPS), der **Scan-Knopf** (⌖) liest QR-Codes auf Rollen, Deckeln und Regalfächern und öffnet direkt die passende Rolle oder das Fach. Der **Käfer-Knopf** öffnet *Fehler melden* mit der Seite, auf der du gerade bist (Kapitel 21).

<!--{div .cols}-->

<!--{div}-->

### Am PC

- Öffne die Adresse im Browser (Chrome, Edge, Firefox).
- Die Seiten sind zentriert und gut lesbar, Dialoge öffnen sich als Fenster in der Mitte.
- Ideal zum Einbuchen von Ware, für Einstellungen, Auswertungen und Bestellmails.

**Schnellsuche:** Klick links oben auf <span class="ui">Suchen</span> oder drück Strg+K (am Mac Cmd+K) oder „/“. Tipp ein, was du suchst: eine Seite, eine Rolle, ein Projekt, einen Drucker oder eine Einstellung. Mit den Pfeiltasten wählst du einen Treffer, Enter öffnet ihn, Esc schließt das Fenster. Für häufige Seiten drückst du erst „g“ und dann einen Buchstaben, zum Beispiel „l“ für Lager. „?“ zeigt dir alle Kürzel. Willst du sie nicht, schalte unter *Einstellungen › Funktionen* „Schnellsuche und Tastenkürzel“ aus.

**Update-Hinweis:** Gibt es eine neue Version, siehst du als Admin „Update da“, am PC links im Menü und am Handy am Reiter „Mehr“. Ein Klick führt dich zu *Status & Updates*. Der Hinweis bleibt, bis du aktualisiert hast. Schaltest du die Updatesuche aus, verschwindet er.

<!--{/div}-->

<!--{div}-->

### Am Handy

- Adresse öffnen und **Zum Startbildschirm hinzufügen** (Android: Menü ⋮, iPhone: Teilen-Symbol).
- Dialoge kommen von unten. Ideal in der Werkstatt: Rolle scannen, wiegen, ins AMS legen, Druck bewerten.
- Von unterwegs geht es über einen VPN-Zugang ins Heimnetz (z. B. WireGuard an der FRITZ!Box).

<!--{/div}-->

<!--{/div}-->

<!--{div .pair style="grid-template-columns:85mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-quick-search.jpg" alt="Bildschirmfoto (PC): Schnellsuche mit Treffern"><figcaption><span class="chip">PC</span>Schnellsuche mit Treffern</figcaption></figure>

<!--{/div}-->

<!--{div .tip tight}-->
**Darstellung:** Hell, Dunkel, automatisch oder nach Uhrzeit, dazu Stile wie Layerholm (Petrol und Sand, Vorgabe bei neuen Installationen), Klassisch, Glas, Windows 11, Werkstatt (große Knöpfe), Kompakt, Hoher Kontrast, Papier, Nachtmodus Rot, Android- und Mac-ähnlich und eine eigene Akzentfarbe. Im Nachtmodus Rot steht der Farbname an der Spule. Hell oder dunkel, Stil und Akzentfarbe wählt jeder für sein Gerät, auch ohne Admin-Rechte (<span class="ui">Einstellungen › Darstellung</span>); ein eigenes Hintergrundbild gilt für alle Geräte. Willst du es auf einem Gerät nicht sehen, setz dort *auf diesem Gerät nicht anzeigen*. Bei *Drucker &amp; Mehrfarb-Einheiten live* wählst du *Mit Grafiken* oder *Bisherige Ansicht*. Die Bilder in diesem Heft zeigen die Darstellung „Hell“.
<!--{/div}-->

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-more.jpg" alt="Bildschirmfoto (PC): Menü links mit allen Bereichen, rechts die Seite Mehr"><figcaption><span class="chip">PC</span>Menü links mit allen Bereichen, rechts die Seite <i>Mehr</i></figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-more.jpg" alt="Bildschirmfoto (Handy): Mehr mit Suche"><figcaption><span class="chip m">Handy</span>Mehr mit Suche</figcaption></figure>

<!--{/div}-->

<!--{div .keep}-->

### Wartet auf dich

Unter *Mehr › Wartet auf dich* steht, was gerade etwas von dir braucht: pausierte oder fertige Drucke, Rollen ohne Platz, Wartung, Druckwünsche, Nachbestellungen, verliehene Rollen, feuchte Lagerorte, Mahnungen und eine fehlgeschlagene Sicherungskopie. Mit den passenden Funktionen kommen fertige Sachen zum Abholen, fehlende Teile, überschrittene Liefertermine und offene Defekte dazu. Dringendes steht oben. Darunter steht je Art ein Abschnitt mit eigenem Zeichen, etwa Wünsche, Termine oder Wartung, das Älteste zuerst. Tippe auf einen Satz, und du landest an der Stelle. Erledigtes verschwindet. Nur bei „Nimm das Teil von der Druckplatte“ tippst du auf **Erledigt**, denn das merkt der Drucker nicht selbst. Mit **Später erinnern** (am Handy die Uhr) blendest du einen Punkt für einen Tag aus, außer bei einem pausierten Druck. Jedes Konto sieht nur, was es erledigen darf. Die Liste schickt keine Nachrichten. Die Funktion ist ab Werk an (*Einstellungen › Funktionen*).

### Startübersicht

Die **Startübersicht** ist dein Dashboard. Sie zeigt Kacheln mit dem, was gerade wichtig ist: **Wartet auf dich**, **Drucker** (Stand und Restzeit), **Rollen fast leer**, **Nachbestellen**, **Wartung**, **Druckwünsche**, **Termine** (heute und diese Woche), **Warteschlange**, **Lager** (Rollen, Restmaterial, Wert), **Trockenbox** (Luftfeuchte), **Waage** (letzte Messungen), **Letzter Druck** und die Kachel *Was kostet das?*. Eine Kachel erscheint nur, wenn ihre Funktion unter *Einstellungen › Funktionen* eingeschaltet ist und dein Konto die zugehörige Seite sehen darf. Mit „Nur ansehen“ siehst du nicht mehr als dort. Die Zahlen kommen aus dem, was Layerholm schon weiß; für die Kacheln fragt die App keinen Drucker zusätzlich ab. Nennt *Wartet auf dich* schon alle Wünsche, Wartungen oder Nachbestellungen, entfällt die eigene Kachel dazu.

Oben stehen die Drucker mit Balken und Restzeit, dann *Wartet auf dich* mit drei Einträgen und einem Knopf, der alle zeigt. Kacheln ohne Meldung stehen gesammelt in *Alles ruhig*. Ordnest du selbst, gilt deine Ordnung und jede Kachel steht für sich.

Mit *Kacheln anpassen* (unten auf der Seite) wählst du, welche Kacheln du siehst, und schiebst sie mit den Pfeilen nach oben oder unten. Das geht auch mit der Tastatur. Die Wahl gilt nur für dein Konto, auf allen Geräten. *Standardordnung* bringt die ursprüngliche Reihenfolge und Auswahl zurück, die App fragt vorher nach. Am Handy stehen die Kacheln untereinander, am PC in mehreren Spalten. Du findest die Seite unter *Mehr › Drucken*. Willst du sie gleich beim Öffnen sehen, wähle sie als Startseite (unten).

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

<div class="tip"><b>Die Tour</b><br>Nach der Einrichtung fragt die App: „Soll ich dir die App kurz zeigen?“. Tippst du auf <i>Später</i>, fragt sie an einem anderen Tag noch einmal. Die Tour zeigt in wenigen Schritten die wichtigsten Seiten und ändert nichts. <i>Beenden</i> oder die Taste Esc schließt sie. Danach bist du wieder auf der Seite, auf der du sie gestartet hast. Neu startest du sie unter <i>Mehr › Hilfe › Tour starten</i>.</div>

<figure class="desk"><img src="../booklets/images/desk-tour.jpg" alt="Bildschirmfoto (PC): Die Tour erklärt das Lager" style="max-height:50mm"><figcaption><span class="chip">PC</span>Die Tour, Schritt 1 von 7</figcaption></figure>

<!--{div .tip .warn tight}-->
**Wie gut erprobt:** Der Autor nutzt Layerholm seit November täglich mit einem Bambu Lab H2C. Rechnungen, Mahnungen, Kunden, Modellbibliothek, Webhooks und API-Schlüssel laufen bisher nur in automatischen Tests, noch nicht im echten Betrieb. Dasselbe gilt für Fertige Teile, Auftragszettel und „Wartet auf dich“. Die neuesten Funktionen sind an keinem echten Gerät und mit keinem echten Shop erprobt, etwa Mehrere starten, die Bediener-Ansicht, die Schichtvorschau und das Einlesen von Shop-Bestellungen. Ein Webhook ruft eine Adresse auf, wenn etwas passiert; ein API-Schlüssel ist ein Zugang für andere Programme. Die App auf dem iPhone ist nicht erprobt, außer Nachrichten und Links im Gast-Zugang.
<!--{/div}-->

**Wenn zwei Geräte dasselbe bearbeiten:** Beim Speichern schickt die App nur die Felder, die du geändert hast. Hat inzwischen jemand anderes dasselbe Feld geändert, zeigt sie beide Werte und fragt, ob du überschreiben willst. Läuft deine Anmeldung ab, während ein Fenster offen ist, meldest du dich darüber neu an und speicherst dort.

<!--{/section}-->

<!--{section .kap #k2}-->

<!--{div .keep}-->

## 2. Anmelden und Benutzer

<!--{.lead}-->
Layerholm ist mit Name und Passwort geschützt. Jedes Gerät meldet sich einmal an und bleibt dann ein Jahr angemeldet.

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-login.jpg" alt="Bildschirmfoto (PC): Anmeldung im Browser" style="object-view-box: inset(11% 10% 12% 10%)"><figcaption><span class="chip">PC</span>Anmeldung im Browser</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-login.jpg" alt="Bildschirmfoto (Handy): Anmeldung" style="object-view-box: inset(11% 0 12% 0)"><figcaption><span class="chip m">Handy</span>Anmeldung</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

### Erster Start

Bei einer neuen Installation gibst du zuerst den **Einrichtungscode** ein. Nach dem Windows-Setup und über den fertigen Link am Ende einer Linux- oder Proxmox-Installation trägt Layerholm ihn selbst ein. Sonst findest du ihn unter Windows im Startmenü bei **Layerholm Einrichtungscode**, bei Docker und Home Assistant im Protokoll, sonst in der Datei `setup-code.txt` im Datenordner. Rät ein Gerät den Code falsch, sperrt es nur sich selbst; dein Gerät mit dem richtigen Code kommt weiter hinein. Kommen von vielen Geräten zusammen zu viele falsche Codes, sperrt Layerholm die Eingabe falscher Codes für höchstens zehn Minuten; ein Neustart hebt die Sperre sofort auf. Der Code selbst bleibt über Neustarts gleich und verschwindet, sobald das erste Konto angelegt ist. Ohne Code legst du weder ein Konto an noch spielst du Daten ein.

Danach legst du ein **Admin-Konto** an (Name und Passwort, mindestens 8 Zeichen). Dann führt ein kurzer **Einrichtungsassistent** in fünf Schritten durch: *Was möchtest du nutzen?* („Druckst du auch für andere?“, Kapitel 3), *Drucker verbinden* (im Netz suchen oder von Hand eintragen), *Aufs Handy holen* (QR-Code), die *Sicherung* (auf Wunsch mit Passwort verschlüsselt) und *Erste Rolle*. Im letzten Schritt kannst du auch Beispieldaten laden. Die Suche nach neuen Versionen ist dort angehakt, du kannst sie abwählen. Danach folgen der gewählte Drucker und die erste Rolle samt Lagerort. Schritt für Schritt im Heft „Installation und Einrichtung“, Kapitel 6.

### Rollen

<table class="t">
    <tr><th style="width:30mm">Rolle</th><th>Darf</th></tr>
    <tr><td><b>Admin</b></td><td>Alles, auch Einstellungen, Benutzer und Datensicherung.</td></tr>
    <tr><td><b>Werkstatt</b></td><td>Lager, Drucke, Einkauf, Ware einbuchen und Unterwegs; beim Verkaufen auch Kunden, Rechnungen ausstellen und Zahlungen buchen. Keine Einstellungen (auch keine Drucker anlegen), keine Benutzer, keine Sicherungen. Protokoll und Unkostenbeiträge sieht nur ein Admin. Nur ein Admin storniert, schreibt Gutschriften, nimmt Zahlungen zurück, ändert Kaufbelege, leert den Papierkorb, importiert und räumt Dateien auf. Auch die E-Mail-Adresse und die Art eines Kunden ändert nur ein Admin, bei Firmen, Vereinen und Behörden dazu Name und Anschrift.</td></tr>
    <tr><td><b>Nur ansehen</b></td><td>Sieht Lager, Drucker und Drucke, ändert nichts. Kunden, Rechnungen, Buchhaltung, Verkaufspreise, Kalkulation, Exporte und Bankangaben bleiben verborgen, ebenso Adressen, Seriennummern und Kamera-Adressen der Drucker und die Namen hinter Rollen und Drucken („für wen“, „verliehen an“). Statt des Titels eines Druckwunschs sieht sie „Druckwunsch 12“. Namen von Projekten, die aus einem angenommenen Wunsch entstanden sind, bleiben. Was du laut Ware einbuchen, Unterwegs und Ausgaben bezahlt hast, sieht diese Rolle auch nicht; Material- und Druckkosten sind sichtbar. Gut für Familie oder Kollegen, die nur schauen wollen, was gerade druckt.</td></tr>
    <tr><td><b>Gast</b></td><td>Kein Konto der App. Gäste laufen allein über den Gast-Zugang (Kapitel 14): eigene Druckwünsche mit Nachrichten, neuer Wunsch mit Foto und Datei, eigenes Konto dort. In der Benutzerverwaltung gibt es die Rolle nicht.</td></tr>
  </table>

Benutzer anlegen und Passwörter ändern: <span class="ui">Einstellungen › Konto &amp; Benutzer</span> (Bild in Kapitel 21). Löschst du einen Benutzer, steht an Notizzetteln, Druckersperren, Reparaturen, Auftragszetteln und Reset-Links „gelöschtes Konto“ statt seines Namens, auch im Papierkorb. Im Protokoll bleibt der Name bis zu 90 Tage, auf Mahnungen und in alten Sicherungen länger. Seine Passkeys und verbundenen Assistenten sind dann weg. Änderst du dein Passwort, meldet die App deine anderen Geräte ab und trennt deine verbundenen Assistenten. Ein Admin kann jedem Benutzer ein neues Passwort setzen, das löscht auch dessen Passkeys und trennt dessen Assistenten. Nach fünf falschen Passwörtern wartet die Anmeldung (erst 1 Minute, dann länger); im Heimnetz zählt das je Konto und Adresse, damit ein Fehlversuchs-Sturm nicht alle aussperrt. Von außen zählt die App je Adresse und je Konto. Auch ein richtiges Passwort ohne Zwei-Faktor zählt dort als Fehlversuch und steht im Protokoll. Für Admins empfohlen: die **Zwei-Faktor-Anmeldung** mit einer Authenticator-App (gleiche Stelle). Ist die App auf demselben Handy, tippst du auf **In der Code-App öffnen** oder **Schlüssel kopieren**.

### Passkeys

Unter *Mein Konto* legst du mit **+ Passkey hinzufügen** einen Passkey an. Die App fragt dabei dein Passwort, dein Gerät fragt nach Fingerabdruck, Gesicht oder PIN. Danach meldest du dich mit **Mit Passkey anmelden** an. Dein Passwort gilt weiter. Du kannst bis zu 10 Passkeys anlegen, umbenennen und löschen. Mit echten Geräten sind Passkeys noch nicht erprobt.

<figure class="desk"><img src="../booklets/images/desk-step-passkeys.jpg" alt="Bildschirmfoto (PC): Passkeys im Konto"><figcaption><span class="chip">PC</span>Passkeys im Konto</figcaption></figure>

Ein Passkey gilt nur unter der Adresse, unter der du ihn angelegt hast. Der Browser verlangt HTTPS oder localhost und eine Adresse mit Namen, über eine IP-Adresse geht es nicht. Von außen meldest du dich damit nur an, wenn dein Konto die Zwei-Faktor-Anmeldung nutzt.

Hast du ein Gerät verloren, lösche den Passkey in deinem Konto. Ein Admin kann auch die Zwei-Faktor-Anmeldung zurücksetzen oder dir ein neues Passwort geben, beides löscht deine Passkeys und trennt deine verbundenen Assistenten. Ein Umzug auf eine neue Installation übernimmt sie nicht.

### Rechte je Bereich

Als Admin öffnest du ein Konto unter *Benutzer* und klappst **Rechte je Bereich** auf. Die Rolle bleibt die Vorlage. Je Bereich wählst du *Wie die Rolle*, *Erlaubt* oder *Nicht erlaubt*: Drucker steuern; Drucke und Wartung erfassen; Lager ändern; Einkauf und Ausgaben; Kunden, Namen und Rechnungen; Preise und Kosten sehen; Druckwünsche bearbeiten.

<figure class="desk"><img src="../booklets/images/desk-step-rights.jpg" alt="Bildschirmfoto (PC): Rechte je Bereich für ein Konto"><figcaption><span class="chip">PC</span>Rechte je Bereich für ein Konto</figcaption></figure>

*Erlaubt* gibt höchstens, was die Werkstatt darf. Admins kannst du nicht einschränken. Benutzer, Sicherung, Verschlüsselung, Zugriff von außen und Einstellungen bleiben beim Admin. Hat ein Konto einen Bereich nicht, fehlen dort die Knöpfe. Seiten, die ganz zu diesem Bereich gehören, sagen: „Dafür hat dieses Konto keine Berechtigung. Ein Admin kann das ändern.“

- Einen Druck starten oder an den Drucker schicken darfst du nur mit *Drucker steuern* und *Drucke und Wartung erfassen*. Entzieht der Admin das Recht während einer laufenden Reihe, startet der Rest nicht.
- Den Shop-Import siehst du nur mit den Bereichen für Drucke, Kunden und Preise.
- Ohne *Preise und Kosten sehen* fehlen Beträge, auch Preise je Kilogramm und der Restwert. Die Auswertung zeigt Striche, die Ausgabenliste öffnet nicht, Belege verschickst du nicht per E-Mail.
- *Nur ansehen* mit erlaubten Druckwünschen sieht Titel, Name und Nachrichten eines Wunschs. Anschrift, E-Mail und Telefon siehst du nur mit *Kunden, Namen und Rechnungen*.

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
- **Inventur** (auch *Mehr › Inventur &amp; Luftfeuchte*): Fach scannen oder Lagerort antippen, dann je Rolle den Strichcode vom Karton (EAN oder Händler-Etikett) oder den QR-Deckel scannen oder in der Liste abhaken. Kennt die App einen Strichcode noch nicht, fragt sie einmal nach der Sorte und merkt ihn sich. Jeder Scan hakt eine Rolle dieser Sorte im Fach ab, ungeöffnete zuerst. Liegen mehr da als erwartet, buchst du eine Rolle von woanders hierher um oder als neue Rolle nach. Fotografiere den Strichcode so, dass er etwa die halbe Bildbreite füllt, gerade, scharf und ohne Spiegeln; erkennt die App nichts, meldet sie „Kein Code erkannt“. Außerhalb der Inventur zeigt ein gescannter Karton im Lager alle Rollen dieser Sorte. Mit **Mehrere Fotos auf einmal auswerten** fotografierst du erst alle Rollen und wertest die Fotos in einem Zug aus; am Ende steht eine Zusammenfassung („7 von 10 Fotos erkannt. Nicht erkannt: …“). Hast du eine Rolle nach dem Abgleich umgelagert, eingelegt, geleert oder gelöscht, lässt *Inventur abschließen* sie in Ruhe und nennt die Zahl. Du kannst jedes Etikett der App scannen: Deckel und Rollen-Etikett haken die Rolle ab. Bei einem Sorten-, Druck- oder Kleinteil-Etikett sagt dir die App, was du stattdessen scannst. Benennst du den Lagerort während der Inventur um, geht sie mit. Löschst du ihn, brichst du die Inventur ab. Brichst du ab, verfallen nur die Haken. Umgebuchte, gewogene und nachgebuchte Rollen bleiben gespeichert, die Rückfrage nennt sie dir.
- **Platz**: Belegung der Lagerorte.
- **QR-Codes**: QR-Deckel und Fachschilder als 3MF zum Drucken.
- **Zahlen oben:** Rollen, Filament in Kilogramm, Restwert und „knapp oder leer“. Tippst du eine Zahl an, filtert die App die Liste. „knapp oder leer“ nutzt dieselbe Grenze wie deine Meldung; Proben und verbrauchte Rollen zählen nicht mit. Rollen ohne Preis fehlen im Restwert, die App nennt ihre Zahl darunter. *Nur ansehen* sieht keinen Restwert.

<!--{/div}-->

<!--{div}-->

### Hinweise und Filter

<figure class="desk"><img src="../booklets/images/desk-step-stock-filters.jpg" alt="Bildschirmfoto (PC): Lagerseite mit Zahlen oben und offenen Filtern"><figcaption><span class="chip">PC</span>Lagerseite mit Zahlen oben und offenen Filtern</figcaption></figure>

- **Mindestbestand**: „1 Sorte unter Mindestbestand“ mit Knopf *anzeigen*.
- **Trocknen und Folie:** Beim Hinweis „2 offene Rollen sollten getrocknet werden“ zeigt *anzeigen* dir die Rollen. Bei neuen Rollen ohne Angabe fragt ein Hinweis „noch eingeschweißt?“, mit *auf einmal festlegen* antwortest du für alle zusammen.
- **Filter:** Tippe auf die Knöpfe für Status, Material und Lagerort, jeder zeigt seine Anzahl. Du kannst mehrere wählen, am Handy wischst du durch die Zeile. Deine gewählten Filter stehen darunter, dort nimmst du sie einzeln weg oder mit *✕ Alle Filter löschen* auf einmal. Die Suche findet Farbe, Hersteller und Material.
- **Mehr Filter:** Merkmale, eigene Arten, fehlende Profile und die Farbsuche.
- **Sortieren:** *Nach Farbname*, *Nach Farbverlauf*, *Wenig Rest zuerst*, *Älteste zuerst*, *Preis je kg* (nicht für *Nur ansehen*) oder *Zuletzt benutzt*. Die letzten vier zeigen die Rollen ohne Sortengruppen, Rollen ohne Angabe stehen am Ende.
- **Farbe** (unter *Mehr Filter*, Funktion „Rolle per Farbe suchen“): Wähle eine Farbe. Über der Liste stehen die Rollen mit der ähnlichsten Farbe.
- **⚠ Profil fehlt** (Funktion „Auf fehlende Slicer-Profile hinweisen“, sobald Filamentprofile eingespielt sind): Sorten ohne Profil tragen „kein Profil“ oder „Profil fehlt für Düse 0,2“, dazu gibt es einen Filter. Nach dem Einspielen schlägt das Fenster *Profile zuordnen* passende Profile zum Anhaken vor.
- **Waagen-Zeichen** an einer Sorte: Wiege die Rolle, denn laut App war sie leer, der Drucker zog aber weiter Filament.
- Rollen im AMS zeigen den Drucker und das Fach, z. B. „AMS (Sunlu) · Fach 3“.
- **Ladenhüter**: angebrochene Rollen, die du lange nicht benutzt hast, ab Werk seit 90 Tagen. Die Zahl (mindestens 14) stellst du unter <span class="ui">Einstellungen › Preise für die Berechnung › Trocknen</span> ein; die Meldung dazu kommt montags um 10 Uhr.
- **Gramm statt Kilo:** Unter 1 kg zeigt die App Gramm. Bei kleinen Rollen meldet sie „fast leer“ erst, wenn höchstens ein Viertel übrig ist (bei 50 g also 12 g).
- **Material-Merkmale** (unter *Mehr Filter*, Funktion „Material-Merkmale als Filter“): Filter nach Carbon/Glasfaser, matt, Seide, schnell, leuchtend, transparent, mehrfarbig, 2,85 mm und TPU-Härte. Die App liest die Merkmale aus Material, Farbe, Hersteller und Notiz.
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
**Rolle ohne Deckel und ohne Etikett:** Tippe bei der Inventur ihre Nummer ins Feld „Nummer eintippen“, z. B. `105`. Sie steht in der Liste neben „Nr.“. Nach dem Tippen oder Scannen bleibt die Schreibmarke im Feld, nach einem Haken in der Liste bleibt die Liste, wo sie ist. Hast du dieselbe Zahl als Kartonnummer gemerkt, schreib `#105`.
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
- **Filament mit mehreren Farben:** Trag unter „Farbcode“ die erste Farbe ein. Mit **+ Weitere Farbe** fügst du bis zu zwei hinzu, mit × nimmst du eine weg. Den Farbnamen schreibst du selbst, zum Beispiel „Blau-Rot“. Neue Rollen derselben Sorte übernehmen die weiteren Farben. Für die vorhandenen lass beim Bearbeiten den Haken „Farbcode für alle Rollen dieser Sorte übernehmen“ gesetzt. Ähnliche Farben, Farbwarnungen, Vorschläge beim Drucken, HueForge, Farbmischer und NFC-Tags nutzen nur die erste Farbe, Gäste sehen beim Wünschen ebenfalls nur sie.
- **Restlänge in Metern:** neben Gramm ungefähr die Meter, gerechnet aus der Dichte (Steckbrief, sonst Standard je Material) und 1,75 mm Durchmesser.
- **Leerspulen-Gewicht lernen:** Beim „Verbraucht“ die leere Spule auf die Waage legen und das Gewicht eintragen, die App merkt es sich je Hersteller und Rollengröße.
- **Mehrere Standorte** (z. B. Keller und Werkstatt) bildest du mit Lagerorten und Unterorten ab: unter *Einstellungen › Lager › Lagerorte* bei Regalen und Boxen „liegt in“ wählen. Ein Unterort übernimmt den Haken „trocken“ vom Ort darüber. Setzt oder entfernst du ihn am Unterort selbst, gilt deine Angabe.
- **Lagerort-Regeln** (Funktion „Lagerort-Regeln und Platzvorschlag“): Im Fenster eines Lagerorts (✎) hakst du unter *Nur für* an, was dorthin gehört: *neue Rollen* (auch Refills), *angebrochene Rollen*, *neue Refills* und *Proben*, mehrere gleichzeitig. Ohne Haken nimmt der Ort alle Rollen. Mit **+ Eigene Art …** legst du eigene Arten an; umbenennen und löschen geht mit ✎. Eine Rolle bekommt ihre *Eigene Art* im Rollenfenster, über die Mehrfachauswahl oder beim Einbuchen. Einen Ort mit nur eigenen Arten schlägt die App nur für solche Rollen vor. Dazu wählst du auf Wunsch Materialien. Beim Einbuchen und beim Zurücklegen aus dem AMS schlägt die App danach einen passenden Platz vor. Ein Fach, bei dem nur *Proben* angehakt ist, nimmt nur Proben auf, Proben dürfen aber auch in andere Orte. Im Vorschlag hat das Probenfach Vorrang.
- **Schublade für Proben:** Liegt ein Unterort, bei dem nur *Proben* angehakt ist, in einem Regal, belegt er im Regal keinen Platz. Das Regal zeigt dann z. B. „21 von 21 belegt · Proben (Schublade) 3/20“. Anlegen: <span class="ui">Einstellungen › Lager › Lagerorte</span>, bei *Nur für* nur *Proben* anhaken, bei *liegt in* das Regal, bei *Max. Rollen* die Plätze der Schublade.
- **Neue Orte, Reihenfolge, Art:** Beim Anlegen übernimmt die *Vorlage* alles außer Name und QR-Etiketten. Die Orte stehen nach Name, bis du mit **Reihenfolge ändern** selbst sortierst; *Nach Name sortieren* stellt die alte Ordnung her. Unter *Art* wählst du *Filament-Lager*, *Zubehör und Ersatzteile* oder, mit der Funktion *Fertige Teile*, *Produktlager* oder *Filament und fertige Teile*.
- **Lagerort löschen:** Liegen dort noch Rollen, fragt die App, wo sie wirklich liegen. Wähle einen anderen Ort oder, bei einer einzelnen Rolle, ein freies Fach im Drucker. Weißt du es noch nicht, stehen die Rollen danach ohne Lagerort im Lager. Holst du den Ort aus dem Papierkorb zurück, liegen sie wieder dort.
- **Feste Fächer:** Trag im Fenster eines Lagerorts (✎) bei *Fächer* ein, wie viele er hat. *Fächer je Reihe* legt fest, wie die App sie anordnet. Mit <span class="ui">Fächer</span> in der Liste der Lagerorte öffnest du das Regal. Zieh eine Rolle auf ein anderes Fach, oder tippe erst sie und dann das Ziel an. Am Handy hältst du sie kurz gedrückt, bevor du ziehst. Liegt dort schon eine Rolle, fragt die App, ob du tauschen willst. Jeden Zug kannst du rückgängig machen. Rollen, die im AMS stecken oder in der Inventur fehlen, lassen sich nicht verschieben. Unter *Etiketten* druckst du einen QR-Code je Fach.
- **AMS und CFS brauchen keinen Lagerort.** Die Fächer führt die App selbst, über *+ Lagerort anlegen* steht dazu ein Hinweis. Gibst du einem Ort einen Namen mit AMS, CFS, MMU, ACE oder einer deiner Einheiten, fragt die App vor dem Speichern nach. *Einstellungen › Lager › Lagerorte* zeigt auch die Fächer deiner Drucker mit den Rollen darin.
- **Restgewicht-Konflikt:** Hat sich das Gewicht einer Rolle inzwischen an anderer Stelle geändert, fragt die App, welcher Wert gilt.

<!--{div .pair style="grid-template-columns:140mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-bins.jpg" alt="Bildschirmfoto (PC): Die Fächer eines Regals"><figcaption><span class="chip">PC</span>Die Fächer eines Regals</figcaption></figure>

<!--{/div}-->

### Lager-Werkzeuge

*Mehr › Lager-Werkzeuge* bündelt kleine Helfer (nicht zu verwechseln mit *Werkzeuge ▾* im Lager). Jeden kannst du einzeln abschalten. Als Reiter oben findest du:

- **Reste:** fast leere Rollen und was du früher mit so wenig Filament schon gedruckt hast.
- **Farbe suchen:** Wähle eine Farbe oder füge einen Farbcode ein. Die App zeigt die ähnlichsten Rollen im Lager.
- **Vergleichen:** zwei Sorten nebeneinander mit Preis je kg, Verbrauch, Fehldrucken und Druckwerten.
- **Aufräumen:** doppelte Farb-Schreibweisen zusammenführen, alte Steckbriefe und leere Lagerorte löschen.
- **Preise:** bezahlte Preise je kg einer Sorte über die Zeit, dazu die Preisprüfung.
- **Verliehen:** Auf der Rollenkarte *Verleihen* antippen, Namen und Rückgabedatum eintragen. Ist das Datum vorbei, erinnert die App einmal am Tag um 10 Uhr. In der Inventur steht die Rolle getrennt unter „Verliehen“ und zählt nicht als fehlend. Ist sie wieder da, tippst du auf *Zurückbekommen* auf der Rollenkarte, in der Inventur auf *Ist zurück*, oder du scannst sie. Verleihst du eine Rolle, die laut App in einem Fach steckt, fragt die App, ob du sie herausgenommen hast. Meldet der Drucker sie ohne Unterbrechung weiter im selben Fach, bleibt sie als verliehen eingetragen. Legst du eine verliehene Rolle ins Fach, fragt die App, ob sie zurück ist. Liest der Drucker ihren Chip, gilt sie als zurück. Solange eine Rolle verliehen ist, nennen Trockenempfehlung und Ladenhüter sie nicht. Die Lager-Datei (CSV) nennt am Ende die Rollennummer und, bei verliehenen Rollen, unter „Verliehen an“ den Namen.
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

Oben auf der Karte liest du vier Zahlen: **Rest** (mit Balken, Metern und Restwert), **Bisher verbraucht**, **Je Woche** und **Leer etwa**. Darunter liegen die häufigsten Knöpfe und ein Diagramm mit dem Verlauf. Alles Weitere findest du unter **Weitere Aktionen** und **Daten zur Rolle**. Am PC sind beide Abschnitte offen, am Handy tippst du sie auf.

**Verlauf:** Jeder Punkt steht für eine Buchung oder Wiegung, die gestrichelte Linie zeigt die Vorhersage. Wähle *30 Tage*, *90 Tage* oder *Alles*. Tippst du auf einen Punkt, siehst du Datum, Gramm und Grund und kommst mit *Zum Druck* zum Druck. Am PC gehen auch die Pfeiltasten und Enter. Wo die App den Rest nicht kannte, hat die Linie eine Lücke.

<figure class="desk"><img src="../booklets/images/desk-step-spool-history.jpg" alt="Bildschirmfoto (PC): Rollenkarte mit Verlauf und Vorhersage, wann die Rolle leer ist"><figcaption><span class="chip">PC</span>Rollenkarte mit Verlauf und Vorhersage, wann die Rolle leer ist</figcaption></figure>

**Restwert:** Die App rechnet den Rest mit demselben Preis je Gramm wie bei den Druckkosten. Ohne Preis an der Rolle fehlt die Zeile.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-spool.jpg" alt="Bildschirmfoto (PC): Rollenkarte"><figcaption><span class="chip">PC</span>Rollenkarte</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-spool.jpg" alt="Bildschirmfoto (Handy): Rollenkarte"><figcaption><span class="chip m">Handy</span>Rollenkarte</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<table class="t">
    <tr><th style="width:34mm">Knopf</th><th>Wirkung</th></tr>
    <tr><td><b>Wiegen</b></td><td>Rolle mit Spule auf die Waage, Wert eintragen. Die App zieht das Leergewicht der Spule ab (je Hersteller einstellbar). Den Wert trägst du bei „Mit Spule gewogen“ ein. Kennt die App das Leergewicht nicht, wiege einmal eine leere Spule und trag den Wert ein; er gilt für alle Rollen dieses Herstellers in dieser Größe. Die Gewichte der Leerspulen stehen unter <i>Einstellungen › Lager › Leerspulen</i>, je Rollengröße eine eigene Zeile. Schreibweisen wie „Bambu Lab“ und „BambuLab“ stehen in einer Zeile (Vorgabe z. B. Bambu 237 g, Filament Unger 235 g, Sunlu 221 g). Ohne eigenen Wert nimmt die App den Wert der Filament-Datenbank für genau diese Größe. Hat eine Rolle eine andere Spule, trägst du unter <i>Bearbeiten › Leerspule (g)</i> ihren Wert ein; leer heißt Wert des Herstellers. Die Rollenkarte zeigt, wann du die Rolle zuletzt gewogen hast (Waage oder von Hand).<br>Mit der selbst gebauten Waage (Kapitel 26) geht es auch ohne Tippen: Rolle im AMS antippen › <i>Mit Waage wiegen</i>.<br>Bucht die Waage eine neue Rolle, bei der mehr als 5 % und mehr als 20 g fehlen (Rollen bis 50 g: mehr als 5 g), gilt sie als angebrochen. Für Rollen ohne Chip und Deckel braucht die Waage Firmware 2.8 (Firmware: das Programm auf der Waage). Ist eine Rolle mehr als 50 g und mehr als 3 % ihrer Füllmenge schwerer als beim letzten Rest, fragt die App „Das sind 180 g mehr als vorher. Richtige Rolle?“ (Funktion „Aufräum-Hinweise“). Die Waage (Kapitel 26) speichert trotzdem. Auf der Rollenkarte nimmst du das mit <i>Rückgängig</i> zurück oder bestätigst mit <i>Passt so</i>.</td></tr>
    <tr><td><b>Verbrauch abziehen</b></td><td>Du trägst ein, wie viel Gramm du verbraucht hast, die App zieht sie vom Rest ab.</td></tr>
    <tr><td><b>Auf Leerspule?</b></td><td>Bei Proben bis 50 g und bei Refills: sagt der App, auf welcher Leerspule das Filament liegt (Kapitel 4).</td></tr>
    <tr><td><b>Deckel zuordnen · Deckel abnehmen</b></td><td>Verbindet einen QR-Deckel mit dieser Rolle oder löst ihn wieder (Kapitel 18). Verpackte Rollen brauchen keinen Deckel, der Strichcode auf dem Karton reicht. Brichst du eine Rolle ohne Deckel an (auch durch Wiegen), fragt die App „Deckel aufstecken?“: freien Deckel in die Nabe stecken, <i>Deckel scannen</i> oder die Nummer eintippen, „Später“ geht auch. Im Fenster <i>Bearbeiten</i> zeigt die Zeile <i>QR-Deckel</i> den Deckel; dort scannst, ordnest oder nimmst du ihn ab.</td></tr>
    <tr><td><b>Kalibrierung · Trocknen · In den Trockner · Preise</b></td><td>Kalibrierwerte, Trocknungsprotokoll, Trockner-Steckdose und bezahlte Preise. Die Knöpfe siehst du, wenn die passende Funktion an ist.</td></tr>
    <tr><td><b>Anbrechen · Verbraucht · Zurückholen</b></td><td>Der Knopf wechselt mit dem Zustand. <i>Anbrechen</i> markiert eine neue Rolle als angebrochen. Ohne gewogenen Rest hat sie weiter ihr volles Gewicht. War eine neue Rolle schon leer, meldest du sie unter *Weitere Aktionen* mit *Verbraucht*. <i>Verbraucht</i> meldet sie leer: Sie verschwindet aus dem AMS und dem Bestand und steht weiter unter dem Filter <i>Verbraucht</i>. Von dort holt <i>Zurückholen</i> sie zurück.</td></tr>
    <tr><td><b>Verleihen · Zurückbekommen</b></td><td>Funktion „Verliehen“: Namen und Rückgabedatum eintragen (Kapitel 4).</td></tr>
    <tr><td><b>Zuletzt gedruckt</b></td><td>Die letzten 4 Drucke mit dieser Rolle, oben die Zahl aller Drucke und ihre Gramm. Der Abschnitt erscheint ab dem ersten Druck und ist zugeklappt.</td></tr>
    <tr><td><b>Ist eingeschweißt · Ausgepackt</b></td><td>Nur bei <b>neuen</b> Rollen. „Ist eingeschweißt“ markiert eine Rolle, die noch in der Folie steckt (Schloss in der Lagerliste, keine Trocknen-Hinweise). „Ausgepackt“: Ab jetzt zählt die Zeit fürs Trocknen, auch wenn die Rolle noch nicht angebrochen ist.</td></tr>
    <tr><td><b>Luftdicht verpackt · Ausgepackt</b></td><td>Für angebrochene oder ausgepackte Rollen im <b>Vakuumbeutel</b> oder in einer <b>dichten Box</b> mit Trockenmittel: Die Zeit fürs Trocknen pausiert, bis du sie wieder herausnimmst (oder ins AMS legst).</td></tr>
    <tr><td><b>Je Woche · Leer etwa</b></td><td>Die App rechnet mit deinem Verbrauch der letzten 60 Tage. Unter 20 g steht dort „noch zu wenig Daten“. Liegt das Ende mehr als ein Jahr entfernt, steht dort „in über 1 Jahr“. In der Lagerliste zeigt eine Sanduhr die Rollen, die in den nächsten drei Wochen leer werden.</td></tr>
    <tr><td><b>Ins AMS legen</b> (liegt sie schon drin: <i>Anderes Fach</i>)</td><td>Drucker, AMS-Einheit und Fach antippen; ist das Fach belegt, fragt die App, wohin die alte Rolle kommt. Nach <i>Anbrechen</i> bietet die App das gleich an. Gibt es noch keine Einheit, legt ein Admin sie über den Knopf an der Meldung an und wählt danach das Fach.</td></tr>
    <tr><td><b>Bearbeiten</b></td><td>Alle Daten der Rolle: Ort, Preis, Kaufdatum, Leerspule, Notiz.</td></tr>
    <tr><td><b>Farbe</b></td><td>Fehlt der Rolle ein Farbwert, zeigt die App eine Farbe nach dem Namen und schreibt „Farbe aus dem Namen geschätzt“ dazu.</td></tr>
    <tr><td><b>Etikett · NFC</b></td><td>Papier-Etikett mit QR-Code, das Papier wählst du auf der Druckseite; Link für einen NFC-Aufkleber (Kapitel 18).</td></tr>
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

### Weg der Rolle

Auf der Rollenkarte steht unter *Weg der Rolle*, wann die Rolle an welchen Ort, in welches Fach oder in welches AMS kam. Die App merkt sich die letzten 50 Einträge je Rolle und beginnt damit beim Update. Namen von Personen speichert sie dort nicht.

<!--{div .pair style="grid-template-columns:120mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-spool-way.jpg" alt="Bildschirmfoto (PC): Weg der Rolle auf der Rollenkarte"><figcaption><span class="chip">PC</span>Weg der Rolle auf der Rollenkarte</figcaption></figure>

<!--{/div}-->

### Trockenmittel

Schalte unter *Einstellungen › Funktionen* „Trockenmittel“ ein (ab Werk aus). Dann trägst du bei einem trockenen Lagerort oder einem AMS Sorte, Menge und das letzte Wechseldatum ein und wählst, nach wie vielen Tagen dich die App erinnert. Hat der Lagerort einen Sensor, erinnert dich die App auf Wunsch auch ab einer bestimmten Luftfeuchte. Ist es so weit, steht eine Zeile unter *Wartet auf dich*. Tippe nach dem Wechseln auf <span class="ui">Gewechselt</span>.

<!--{div .pair style="grid-template-columns:110mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-desiccant.jpg" alt="Bildschirmfoto (PC): Trockenmittel im Fenster des Lagerorts"><figcaption><span class="chip">PC</span>Trockenmittel im Fenster des Lagerorts</figcaption></figure>

<!--{/div}-->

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

- *Lager › Kleinteile*: Einschmelzmuttern, Magnete, Schrauben, Kugellager … mit Bestand, Mindestmenge, Lagerort und Nachkauf-Link. ＋/− bucht (mit Umschalt-Taste: Menge eingeben). Mehr als da ist, bucht die App nicht aus, sie nennt dir den Bestand. Fällt der Bestand durch eine Buchung unter die Mindestmenge, kommt eine Meldung. Bei Teilen unter der Mindestmenge setzt der Knopf mit dem Einkaufswagen das Teil auf den Einkaufszettel. Löschst du ein Kleinteil, liegt es 30 Tage im Papierkorb.
- **Benötigtes Material je Modell** (Modell in der Bibliothek öffnen › *Benötigtes Material* › *✎ Material bearbeiten*): welche Teile ein Druck braucht, mit ✓/✗ gegen den Bestand; neue Teile lassen sich dort direkt anlegen. Gilt auch, wenn das Modell in die Warteschlange kommt. „Verbrauch abbuchen …“ zieht sie für *n* Stück ab.
- **Sortiment aufteilen:** Ein Set (z. B. „M3-Schraubenset, 1051 Stück“) antippen › *Set aufteilen …*, je Größe eine Zeile mit Anzahl. Daraus werden eigene Kleinteile mit Bestand und Stückpreis (Set-Preis ÷ Stückzahl); bleibt nichts übrig, verschwindet das Set, Kauf und Stücklisten wandern zum ersten neuen Teil. So rechnet die Stückliste genau, und du siehst, was noch da ist.
- **Doppelte zusammenführen:** Zweimal dasselbe gekauft und zwei Einträge? Einen antippen › *⇄ Zusammenführen …*: Die App addiert den Bestand, mittelt den Stückpreis nach Menge und hängt die Verweise um. Zählen beide Einträge in verschiedenen Einheiten, fragt die App vorher. Das Zusammenführen kannst du nicht rückgängig machen. Die Liste weist oben auf Doppelte und Sortimente hin.
- **Kosten je Druck:** Braucht ein Druck Kleinteile, kosten sie mit (Preis je Einheit × Menge), in *Druck erfassen* und unter *Schnell rechnen* bei „Kleinteile“. Kommt der Druck aus der Warteschlange, übernimmt die App das dort eingetragene Material (gleicher Name) automatisch; die Druckkosten zeigen eine eigene Zeile „Kleinteile“.
- **Aus den Ausgaben:** Ausgaben mit der Kategorie „Kleinteile“ stehen unten unter *Gekauft*. *Ins Lager …* legt daraus ein neues Kleinteil an oder bucht die Menge bei einem vorhandenen zu (bei einem neuen Teil rechnet die App den Stückpreis aus dem Betrag).

### Leerspulen

- *Lager › Leerspulen*: je Sorte (z. B. „Bambu Lab Mehrweg-Spule“) die Anzahl mit + und − führen.
- Sorten mit „Beim Aufbrauchen automatisch +1“ zählen selbst eine dazu, wenn eine passende Rolle (gleicher Hersteller und Größe) leer wird.
- **Refills** (Häkchen „Refill“ an der Rolle): Brichst du einen an, ist eine Mehrweg-Spule belegt (−1). Ist er aufgebraucht, ist sie wieder frei (+1).
- **Eigenes Gewicht:** Wiegen deine Spulen verschieden, z. B. selbst gedruckte, leg je Art eine Sorte an und trag *Leere Spule wiegt (g)* ein. Der Refill übernimmt das Gewicht, beim Wiegen zieht die App es ab. Welche Sorte er nutzt, änderst du in der Rollenkarte mit **Auf Leerspule?**.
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

*Lager › Druckplatten*: jede Platte mit Typ, Größe und Drucker. Beim Anlegen helfen Vorlagen (Bambu Lab Textured PEI, Smooth PEI, Cool Plate SuperTack, Dual-Texture PEI, BIQU CryoGrip Pro, Princore Prinplate …). Sie füllen Name, Typ, Shop und Farbe aus. Bei mehreren Druckern gehört jede Platte zu einem Drucker; erfasst du einen Druck vom Drucker, stehen die Platten zur Wahl, die in diesen Drucker passen, vorausgewählt ist die Platte, die „im Drucker liegt“. Hat der Drucker keine eigene, stehen die Platten ohne Drucker zur Wahl. Die mitgelieferte Platte gehört dem ersten Drucker, den du anlegst. Hat eine Platte bei mehreren Druckern keinen, steht in der Liste „ohne Drucker“. Musterst du eine Platte aus, liegt sie in keinem Drucker mehr. *Rückgängig* legt sie zurück.

Passt eine Platte in weitere Drucker, hakst du sie unter *Passt auch in …* an. Die Platte liegt immer nur in einem Drucker. Wählst du sie an einem anderen, wandert sie dorthin, und am alten Drucker ist keine Platte mehr gewählt. Mit *Rückgängig* nimmst du das zurück. Druckt der alte Drucker gerade, fragt die App vorher. Unter *Kosten je Drucker* bekommt jeder dieser Drucker den gleichen Anteil am Preis.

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
- **Buchen:** Du wählst Anfangsbestand, Reserviert, Verkauft, Eigenbedarf, Verschenkt, Ausschuss oder Korrektur. Verkaufst du nicht, steht dort „Weggegeben“ statt „Verkauft“, und „Verschenkt“ fällt weg. Die Spalte heißt dann „Entnommen“ und zählt auch Eigenbedarf und Geschenke. Unter *Verlauf* änderst oder löschst du Buchungen. Am Handy steht *Buchen* neben der freien Menge, *Verlauf*, Kosten und Umlagern klappst du darunter auf. Die Seite zeigt je Farbe, was gedruckt, lagernd, reserviert und frei ist, und erinnert unter dem Mindestbestand. Fehlt bei mehr als drei Teilen der Mindestbestand, nennt der Hinweis die ersten drei, die übrigen klappst du auf.
- **Kosten je Stück und Wert im Lager:** Die App bildet den Durchschnitt aus den Druckkosten. Fehlt eine Angabe, steht dort „unbekannt“. Der Wert ist keine Bewertung für die Steuer. Stücke, die du für ein Projekt nimmst, zählen dort unter **Aus dem Bestand**. Zuerst nimmt ein Projekt die Stücke, die du für dieses Projekt gedruckt hast. Ihre Kosten stehen schon bei seinen Drucken und zählen nicht noch einmal. Danach kommen freie Stücke, zuletzt die anderer Projekte, jeweils zum Durchschnitt.
- **Lagerorte:** Mit der *Art* Produktlager oder *Filament und fertige Teile* (Kapitel 4) legst du fest, wo Stücke liegen. Du kannst sie umlagern und in der Liste der Lagerorte zählen.
- **Rechnung:** Nach *Rechnung stellen* fragt die App, ob die Stücke aus dem Bestand gehen, und nach einem Storno, ob sie zurückkommen. Was reserviert war, ist dann wieder reserviert. Löschst du ein Projekt, werden seine reservierten Stücke frei. Holst du es aus dem Papierkorb zurück, sind sie wieder reserviert. Die Frage schaltest du unter *Funktionen* mit „Bei Rechnung nach dem Bestand fragen“ aus.

**Marktverkauf** (ab Werk aus, nur bei „Ich verkaufe“): Mit <span class="ui">＋ Markt</span> packst du deine Kiste: Teile, Stückzahl, Preis je Stück, Name und Datum. Die Stücke bleiben in deinem Bestand, sind aber nicht mehr frei. Packliste und Preisschilder druckst du von dort.

Nach dem Markt tippst du auf <span class="ui">Abrechnen</span> und trägst ein, was übrig, verschenkt oder kaputt ist, auf Wunsch auch Bargeld (ohne Wechselgeld) und Kartenzahlungen. Trägst du Bargeld oder Kartenzahlungen ein, zählt dieser Betrag, ein leeres Feld gilt als 0. Sind beide leer, zählt die Soll-Einnahme. Die Vorschau zeigt verkaufte Stücke, Soll-Einnahme und Differenz. Erst <span class="ui">Abschließen</span> bucht Bestand und Einnahme. Unter *Abgerechnete Märkte* nimmst du den Abschluss zurück, solange du für diese Teile danach nichts gebucht oder umgelagert hast.

Rechne jeden Markttag einzeln ab, am besten am selben Abend. <span class="ui">Nächster Tag</span> packt danach den Rest wieder ein. Layerholm ist keine Kasse: Die App schreibt keinen Beleg und vergibt keine Rechnungsnummer.

<!--{div .pair style="grid-template-columns:110mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-market-pack.jpg" alt="Bildschirmfoto (PC): Die Kiste für den Markt"><figcaption><span class="chip">PC</span>Die Kiste für den Markt</figcaption></figure>

<!--{/div}-->

<!--{div .pair style="grid-template-columns:100mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-market-count.jpg" alt="Bildschirmfoto (PC): Vorschau nach dem Zählen"><figcaption><span class="chip">PC</span>Vorschau nach dem Zählen</figcaption></figure>

<!--{/div}-->

<!--{div .pair .short style="--qh:70mm"}-->

<figure class="desk"><img src="../booklets/images/desk-products.jpg" alt="Bildschirmfoto (PC): Fertige Teile mit Kosten"><figcaption><span class="chip">PC</span>Fertige Teile mit Kosten</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-products.jpg" alt="Bildschirmfoto (Handy): Fertige Teile mit Kosten"><figcaption><span class="chip m">Handy</span>Fertige Teile mit Kosten</figcaption></figure>

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k7}-->

<!--{div .keep}-->

## 7. Drucker live, auch mehrere

<!--{.lead}-->
Du verbindest jeden Drucker im Heimnetz (Heft „Installation und Einrichtung“, Kapitel 7): **Bambu Lab**, **Klipper (Moonraker)**, **OctoPrint**, **PrusaLink**, **Creality K1/K2** (Testphase), **Raise3D Pro2** (nur lesen) oder **Elegoo Centauri Carbon** und **Flashforge AD5M, AD5M Pro, AD5X** (Beta, nur lesen, ungeprüft). Oben schaltest du zwischen den Druckern um.

**Zugangscode finden (Bambu Lab):** X1, X1 Carbon, X1E: *Settings › Network › Access code*. H2D: *Setting › Setting › LAN only › Access Code*. Alle anderen Modelle: *Einstellungen › Netzwerk* (LAN-Zugangscode). Die Wege für X1 und H2D stehen so in Bambu Studio, an echten Druckern sind sie ungeprüft. Nach einem Update kann der Menüpunkt woanders liegen.

<!--{div .tip .warn tight}-->
**Was geprüft ist:** An einem echten Drucker ist nur der Bambu Lab H2C erprobt, der K2 teilweise. Alle anderen Bambu-Modelle sowie Klipper, OctoPrint, PrusaLink, Raise3D, Elegoo und Flashforge sind nicht an echten Geräten geprüft.
<!--{/div}-->

<!--{div .pair}-->

<figure class="desk tall"><img src="../booklets/images/desk-printer-h2c.jpg" alt="Bildschirmfoto (PC): H2C Werkbank druckt: beide Düsen mit Hotend, darunter der Düsenwechsler" style="object-view-box: inset(49% 4% 6% 38%)"><figcaption><span class="chip">PC</span>H2C Werkbank druckt: beide Düsen mit Hotend, darunter der Düsenwechsler</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-printer-p1s.jpg" alt="Bildschirmfoto (Handy): umgeschaltet auf P1S Keller"><figcaption><span class="chip m">Handy</span>umgeschaltet auf P1S Keller</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

- Zeichnung deines Modells, auf dem Bett wächst beim Drucken ein Motiv (weiter unten).
- Die Restzeit mit Fertig-Uhrzeit steht groß über der Zeichnung. Dazu Druck, Fortschritt, Schicht und Temperaturen, mit Mess-Steckdose auch die Watt (Kapitel 19).
- Seltenes ist eingeklappt: Defekt, Zettel, Sperren, Aufkleber und Drucker hinzufügen unter *Verwalten*, Düsenwechsler und Druckplatte unter *Düsen und Druckplatte*.
- **Verlauf des Drucks** mit Uhrzeit, auch wenn keine Meldungen eingerichtet sind.
- **Druckerfehler im Klartext** mit Link zum Bambu-Wiki. Die Texte holt die App bei Bambu, sobald ein Bambu-Drucker eingetragen ist, dann wöchentlich.
- **Drucker suchen:** *Im Netz suchen* unter *Einstellungen › Drucker &amp; AMS*. Die erweiterte Suche fragt die Adressen deines Heimnetzes an. Manche Router melden das als „Portscan“, das ist harmlos. Abschalten kannst du die erweiterte Suche unter *Funktionen*.
- **Hinweise im Druck:** Je Eintrag der Warteschlange bis zu 8, etwa „bei 40 %: Magnete einlegen“. Abschalten: *Funktionen › Hinweise im Druck bei Fortschritt*.
- **Fortschritt im Tab-Titel**, abschaltbar unter *Funktionen*.
- **Statuslicht (WLED)** (ab Werk aus): Eine WLED-Lampe zeigt den Stand in Farben. Ungeprüft an echter WLED-Hardware.
- **Drucker sperren** mit Grund: Die Warteschlange schlägt ihn nicht mehr vor, bis du die Sperre aufhebst. Abschalten unter *Funktionen*.

### Rund um den Drucker

- **Zettel schreiben** an den Drucker, bis du ihn mit *✓ Erledigt* abhakst. Gäste sehen ihn nicht.
- **Aufkleber für den Drucker** (QR oder NFC) öffnet seine Seite. ⚠ NFC für den Drucker ist nicht an einem echten Gerät geprüft.
- **Fällige Wartung** steht in einer Zeile unter dem Balken und sperrt nichts. Ausschalten: *Funktionen › Fällige Wartung am Drucker zeigen*.
- **Bambu nach neuer IP wiederfinden** (ab Werk aus): Die Adresse ändert sich nur bei demselben Zertifikat. ⚠ Nicht an einem echten Gerät geprüft.
- **Sensoren aus Home Assistant** (ab Werk aus), bis zu vier je Drucker. ⚠ Nicht mit einem echten Home Assistant geprüft.

<!--{div .tip tight}-->
**Mit zwei Druckern** hat jeder eigene Drucke, Meldungen, Wartung und Kosten. Drucker ohne AMS bekommen das Fach **„Spule am Drucker“**.
<!--{/div}-->

<!--{div .step .wide}-->

### Die kleine AMS-Übersicht in der Druckerkarte

Die Karte zeigt unten alle Einheiten und die externe Spule. Ein Tipp auf ein Fach öffnet die Rolle.

Abschalten: <span class="ui">Einstellungen › Funktionen › Eingelegte Rollen auf der Druckerseite</span>.

<figure class="desk"><img src="../booklets/images/desk-step-ams-mini.jpg" alt="Bildschirmfoto (PC): Die AMS-Übersicht unten in der Druckerkarte (H2C mit drei Einheiten)"><figcaption><span class="chip">PC</span>Die AMS-Übersicht unten in der Druckerkarte (H2C mit drei Einheiten)</figcaption></figure>

<!--{/div}-->

### Andere Hersteller: eigene Zeichnungen

Für andere Hersteller wählst du unter <span class="ui">Einstellungen › Drucker &amp; Mehrfarb-Einheiten › Modell</span> die Bauform. Es sind eigene Zeichnungen, keine Herstellerbilder (Übersicht im Anhang).

### H2C: Hotends und Düsenwechsler

Die Live-Ansicht zeigt je Düse das Hotend mit Laufzeit und darunter den Düsenwechsler. Ein unbekanntes oder getauschtes Hotend ordnest du dort zu, geändert wird nur auf deinen Klick. An einem echten P3C oder H3C ist das nicht erprobt. Die Nachfrage, ob ein Hotend noch steckt, ist auch am H2C nicht erprobt.

### Zusatzkamera

Funktion „Zusatzkamera je Drucker“ (Standard aus): Unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> trägst du die Einzelbild-Adresse einer eigenen Kamera ein.

### Diagnose-Aufzeichnung

**Diagnose aufzeichnen** (nur Admins) schreibt mit, was der Drucker meldet. Zugangsdaten, Adressen, Namen und Dateinamen ersetzt die App durch Platzhalter. Du siehst die Datei, bevor du sie weitergibst, die App sendet nichts.

<!--{div .tip .warn tight}-->
**Von sich aus steuert die App nichts.** Ausnahmen gibt es nur, wenn du sie einschaltest, auf eigene Gefahr: *Live-Steuerung*, Dateien an den Drucker senden, *AMS-Fach vom Handy einstellen* und Steckdosen schalten. **Bambu Lab:** Befehle brauchen den LAN-Modus mit Entwicklermodus, dann gehen Bambu-Cloud und Bambu Handy nicht mehr.
<!--{/div}-->

### Live-Steuerung

<!--{div .tip tight}-->
**⚠ Auf eigene Gefahr:** Die Befehle gehen direkt an den Drucker. Nur nutzen, wenn du ihn siehst oder sicher weißt, dass das Druckbett frei ist. Die Nutzung erfolgt auf eigene Gefahr; die Software wird ohne Gewähr bereitgestellt. Einzelheiten zur Haftung stehen in der Lizenz und im Haftungshinweis.
<!--{/div}-->

Einschalten unter *Funktionen › Live-Steuerung* (Standard aus). Dann gibt es **Pause**, **Fortsetzen**, **Abbrechen** und Heizen, jeweils mit Rückfrage und nur für Werkstatt oder Admin. Pause ist an keinem echten Drucker erprobt.

### Creality K1/K2 ohne Root (Testphase)

<!--{div .tip .warn tight}-->
**Noch nicht an einem echten Gerät geprüft (Testphase).** Das gilt für diese Schnittstelle. Wenn du einen K1 oder K2 hast: Rückmeldung über *Hilfe › Fehler melden* hilft.
<!--{/div}-->

- Funktion einschalten (Standard aus), Typ **„Creality K1 / K2 ohne Root“** wählen, IP-Adresse eintragen. Die App liest nur.
- **Snapmaker U1:** Typ **Klipper (Moonraker)**, Modell **Snapmaker U1**. Mit einem echten U1 ist das nicht geprüft.

### Creality K2, K2 Plus und K2 Pro mit CFS

<!--{div .tip .warn tight}-->
**Teilweise an einem echten K2 geprüft.** **Ungeprüft:** mehrere CFS gleichzeitig, Original-Creality-Spulen mit Chip, die Einheit der Restlänge und die Schichtanzeige. Zeigt das CFS keine Fächer, schick eine Diagnose-Aufzeichnung über *Hilfe › Fehler melden*.
<!--{/div}-->

- **Verbinden:** Typ **Klipper (Moonraker)**, Modell **Creality K2 … (mit CFS)**.
- **CFS anzeigen:** Funktion „Mehrere Fächer bei Klipper &amp; Creality“ (Standard aus). Die App zeigt das CFS unter *AMS*, Restmengen daraus nicht.
- **Abbuchung je Farbe** (Standard an): **Farbe n im Slicer muss dem CFS-Fach n entsprechen**, sonst bucht die App von der falschen Rolle. Abschalten: *Funktionen › Creality: Verbrauch je Farbe abbuchen*.

### Raise3D Pro2 und Pro2 Plus (nur lesen)

<!--{div .tip .warn tight}-->
**Noch nicht an einem echten Gerät geprüft.** Die Anbindung folgt der Beschreibung der Schnittstelle des Druckers. Rückmeldung über *Hilfe › Fehler melden* hilft.
<!--{/div}-->

- Funktion „Raise3D Pro2 lokal anbinden“ einschalten (Standard aus), am Drucker „Enable Remote Access API“ einschalten.
- Typ „Raise3D Pro2 / Pro2 Plus“ wählen, IP-Adresse und Zugriffspasswort eintragen. Das Passwort geht nie über die Leitung, nur eine Signatur. Die App steuert nichts.

### Elegoo, Flashforge und Anycubic (Beta)

<!--{div .tip .warn tight}-->
**An keinem echten Gerät geprüft.** Elegoo und Flashforge liest die App nur, beide sind ab Werk aus (*Funktionen › Für Fortgeschrittene*). Gramm trägst du beim Buchen ein.
<!--{/div}-->

- **Elegoo Centauri Carbon:** Funktion einschalten, Typ wählen, IP-Adresse eintragen.
- **Flashforge Adventurer 5M und AD5X:** Am Drucker „Nur LAN“ einschalten, dann sind Hersteller-App und Cloud aus. IP-Adresse, Seriennummer und Zugangscode eintragen.
- **Anycubic:** Mit Original-Firmware geht es nicht. Mit der Community-Firmware Rinkhals wählst du **Klipper (Moonraker)**, ungeprüft.

### Zeitraffer

- Funktion „Zeitraffer“ (Standard aus) macht aus Kamerabildern ein kurzes Video, zu sehen beim Druck und in Telegram. Braucht `ffmpeg` und Speicherplatz.

### Sicherheit: Trockner, Notfall-Knopf, Rauchmelder

<!--{div .tip .warn tight}-->
**Auf eigene Gefahr:** Diese Funktionen schalten Steckdosen. Sie ergänzen einen Rauchmelder und deine Aufsicht und ersetzen beides nicht.
<!--{/div}-->

- **Filamenttrockner über Steckdose** (Standard aus): Die Dose geht nach der Trockenzeit aus. ⚠ Eigene Filamenttrockner an einer Steckdose: Nicht an echtem Gerät geprüft.
- **Notfall-Knopf „Alle Drucker aus“** (Standard aus) schaltet alle Drucker- und Trockner-Steckdosen sofort aus, auch mitten im Druck. Was nicht ausging, nennt er dir. ⚠ Notfall-Knopf „Alle Drucker aus“: Nicht an echtem Gerät geprüft.
- **Drucker aus- und einschalten** (Standard aus, nur Admin). Die App lehnt das Ausschalten ab, solange gedruckt, getrocknet oder geheizt wird. Warte, bis die Lüfter stehen. ⚠ Am echten Gerät lief bisher nur das Ausschalten eines Bambu Lab H2C. Einschalten über den Knopf und andere Drucker: Nicht an echtem Gerät geprüft.
- **Rauch-/Temperaturmelder** (Standard aus): Schlägt ein Melder in Home Assistant an, schaltet die App die Steckdosen aus und meldet sich. ⚠ Nicht an echtem Gerät geprüft. Ersetzt keinen Rauchmelder!
- **Während eines Rauchalarms** fragt die App vor jedem Einschalten und Druckstart nach, über Telegram und API-Schlüssel lehnt sie ab. Schaltest du eine Dose wieder ein, bleibt sie an.

### Werkstatt-Tablet

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/tab-tablet.jpg" alt="Bildschirmfoto (Tablet): Werkstatt-Tablet: die Drucker nebeneinander, oben Drucker · Warteschlange · Fächer; „Vollbild“ blendet die Leiste aus" style="max-height:85mm"><figcaption><span class="chip">Tablet</span>Werkstatt-Tablet: die Drucker nebeneinander, oben Drucker · Warteschlange · Fächer; „Vollbild“ blendet die Leiste aus</figcaption></figure>

<!--{/div}-->

Funktion „Werkstatt-Tablet“ (Standard aus), dann *Mehr › Werkstatt-Tablet*: eine große Ansicht für die Wand mit Druckern, Fächern und den nächsten Drucken. Ab sechs Druckern siehst du je Drucker eine kurze Kachel mit Stand, Fortschritt und Restzeit, Drucker mit Störung stehen vorn. Fehlen einem Drucker noch Angaben, heißt er „nicht eingerichtet“ und zählt nicht als Störung. Ein Tipp öffnet die volle Ansicht mit Zettel und Bediener-Ansicht.

### Bediener-Ansicht

Funktion *Bediener-Ansicht am Drucker* (ab Werk aus), sie braucht die Warteschlange und das Werkstatt-Tablet. Du öffnest sie mit dem Knopf **Bediener-Ansicht** am Werkstatt-Tablet oder auf der Druckerseite. Auch der QR-Aufkleber des Druckers führt dorthin. Du siehst, was läuft und was als Nächstes kommt. Hake die Schritte ab: Teil abnehmen, Platte, Rollen, Düse. Der Haken beim Abnehmen erledigt auch den Punkt in *Wartet auf dich*, ohne Haken kommt er zurück. Hat ihn dort schon jemand erledigt, prüfst du nur, ob das Bett leer und sauber ist. Mit **QR prüfen** oder dem USB-Scanner prüfst du eine Rolle. Ist es die falsche, nennt die App die erwartete. Willst du sie trotzdem nehmen, tippst du auf *Trotzdem weiter mit dieser Rolle*. **Starten …** öffnet das gewohnte Sende-Fenster. Kann oder darf die App nicht an den Drucker senden, siehst du den nächsten Druck trotzdem, nur ohne diesen Knopf. Nicht an echten Druckern geprüft.

<!--{div .pair style="grid-template-columns:52mm;justify-content:center"}-->

<figure class="mob"><img src="../booklets/images/mob-step-operator.jpg" alt="Bildschirmfoto (Handy): Bediener-Ansicht: nächster Druck mit Prüfliste"><figcaption><span class="chip m">Handy</span>Bediener-Ansicht: nächster Druck mit Prüfliste</figcaption></figure>

<!--{/div}-->

### Wandanzeige

Funktion „Wandanzeige“ (ab Werk aus), dann *Mehr › Wandanzeige*: nur lesen, am besten mit einem Konto *Nur ansehen*. Nicht an echten Druckern geprüft.

### Heiz-Warnung

Die Funktion „Heiz-Warnung“ (ab Werk aus) meldet, wenn mehrere Drucker gleichzeitig aufheizen und eine Sicherung auslösen kann. Sie schaltet nichts ab. Nicht an echten Druckern geprüft.

### Kamerabild schonen

Manche Kameras, vor allem die der H2C, vertragen wenige Abrufe. Darum liegen mindestens 10 Sekunden dazwischen. Abschalten: <span class="ui">Einstellungen › Drucker &amp; AMS</span> › **Kamera schonen**.

**Nur Live-Video** (etwa Creality K2): *Live-Bild öffnen* zeigt die Seite des Druckers.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Bambu verbunden, aber keine Daten | Prüf die Seriennummer. |
| Bambu lehnt einen Befehl ab | Die App nennt den Grund, beim Entwicklermodus auch den Weg. |
| Fehlercode ohne Text | Mit *✎ Text vom Display eintragen* schreibst du ihn selbst. |
| Druckermeldung stört | Funktion „Druckermeldungen ausblenden“ gibt ihr ein ✕. |
| Defekt | **Defekt melden** legt eine Reparatur an (Kapitel 17). |
| Zeitraffer ohne passenden Druck | Die App löscht die Bilder. |
| Rauchalarm, Steckdose nicht erreichbar | Die App versucht es weiter und meldet es. Diese Meldungen lassen sich nicht abschalten; richte einen Weg ein (Kapitel 23). |
| Kamera antwortet nicht | Die App wartet immer länger, *Kamera testen* (Admin) hebt die Pause auf. |
| Rauchmelder antwortet 10 Minuten nicht | Die App meldet es, abgeschaltet wird dann nichts. |
| Melder fällt im Alarm aus | Die Rückfrage-Sperre gilt höchstens 24 Stunden. Der Notfall-Knopf geht immer. |
| Drucker ausschalten, Zustand unbekannt | Die App fragt ein zweites Mal, du entscheidest. |
| Druckersuche unter Docker | Trag dein Netz bei „Anderes Heimnetz durchsuchen“ ein. |
| Zusatzkamera | Eigene Kamera (z. B. Raspberry Pi oder IP-Kamera), nur http/https. Sie ersetzt das Kamerabild: im Kamera-Test, in Telegram, beim Foto am Druckende und im Zeitraffer. Adressen mit `name:passwort@` gehen noch nicht. |
| Creality K1/K2: Druckdatei | Die App kann sie auf diesem Weg nicht holen. |
| Zeitraffer: Platz und Programm | *Einstellungen › Drucker &amp; AMS* zeigt den belegten Platz und ob `ffmpeg` fehlt. Dort stellst du Abstand der Bilder und Aufbewahrung ein. |
| Heiz-Warnung | Ab wie vielen Druckern sie warnt (Standard 3), stellst du unter *Strom &amp; Steckdosen* ein, auf Wunsch auch eine Grenze in Watt. Die Watt sind geschätzt, außer eine Steckdose misst. |
| Unbekanntes Hotend (H2C) | Die App bietet *Hotend zuordnen* an: vorhandenes wählen oder neu anlegen. Passt die Seriennummer zu einem Hotend im Lager, ordnet sie es selbst zu. |
| *Kamerabild* auf der Druckerseite | Der Abruf dauert bis zu einer Minute, *Groß ansehen* öffnet das Bild. Nach einer Minute kommt die Zeichnung zurück. |

<!--{/section}-->

<!--{section .kap #k7b}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Was beim Drucken entsteht: Emoji oder eigene Grafik

<!--{style="max-width:170mm"}-->
Während des Drucks wächst ein **Emoji** oder eine **eigene Grafik** auf dem Bett, in Filament- oder Originalfarben.

<!--{div .pair style="grid-template-columns:70mm 1fr;align-items:center"}-->

<figure class="desk"><img src="../booklets/images/print-motif.jpg" alt="Bildschirmfoto (PC): Das Motiv wächst mit dem Druck. Hier zu 46 % fertig" style="max-height:80mm;object-fit:contain;background:none;border-color:var(--line)"><figcaption><span class="chip">PC</span>Das Motiv wächst mit dem Druck. Hier zu 46 % fertig</figcaption></figure>

Wählen: <span class="ui">Einstellungen › Darstellung › Drucker &amp; AMS live</span>.

<!--{/div}-->

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Emoji wählen

<p>Ein Emoji aus den Gruppen antippen oder ein eigenes einfügen.</p>

<!--{/div}-->

<!--{div}-->

### Eigene Grafik

*📂 Grafik hochladen* (nur Admin): am besten ein **PNG mit transparentem Hintergrund**, mindestens 300 × 300 Pixel.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k8}-->

<!--{div .keep}-->

## 8. AMS live

<!--{.lead}-->
Zeigt, was in jedem AMS-Fach steckt: Material, Farbe, Rest in % und g, Temperatur und Feuchte. Die laufende Rolle dreht sich, der Filamentweg zum Druckkopf leuchtet.

<!--{div .pair}-->

<figure class="desk tall"><img src="../booklets/images/desk-ams-h2c.jpg" alt="Bildschirmfoto (PC): H2C: zwei AMS 2 Pro und ein AMS HT (trocknet) nach Düse geordnet: links die linke, rechts die rechte Düse, unten die Filamentweiche" style="max-height:98mm; object-view-box: inset(43% 8% 0 8%)"><figcaption><span class="chip">PC</span>H2C: zwei AMS 2 Pro und ein AMS HT (trocknet) nach Düse geordnet: links die linke, rechts die rechte Düse, unten die Filamentweiche</figcaption></figure>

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

- **Kleine Übersicht:** Alle Einheiten stehen auch unten in der Druckerkarte (Kapitel 7). Dort erfährst du auch, wie du sie abschaltest.
- **Live**: was der Drucker meldet. **Liste**: Belegung laut App (geht auch ohne Drucker).
- **Am PC** (und am Tablet quer) stehen die Einheiten im Raster nebeneinander, so viele je Reihe, dass die Zeichnung am größten erscheint; ändert sich die Fenstergröße, ordnet die App sie neu an. Die Gehäuse einer Reihe stehen oben auf einer Linie, auch wenn eines gerade trocknet. Jede Spalte hat ihre eigene Leitung, alle laufen unten in die Filamentweiche oder direkt in den Druckkopf. Bei zwei Düsen stehen die Einheiten der linken Düse links und die der rechten Düse rechts, der Druckkopf in der Mitte. Am Handy und am Tablet hochkant stehen die Einheiten untereinander, die der rechten Düse oben.
- Geladene Rollen sind farbig bis in ihre Düse verfolgt. Bei Druckern mit zwei Düsen zeigt der Titel jeder Einheit, an welcher Düse sie hängt.
- Rolle antippen: **wechseln** (neue Rolle wählen, alte zurück ins Lager oder verbraucht), Restgewicht anpassen, mit der Waage wiegen (wenn eine verbunden ist), herausnehmen, bearbeiten. Beim Wechseln steht die gleiche Sorte oben in der Auswahl. Leeres Fach antippen: Rolle einlegen.
- **Erst ins Lager, dann ins Fach:** Eine Rolle muss schon im Lager stehen, bevor du sie einem Fach zuordnest. Das gilt auch fürs Creality CFS. Liegt keine freie Rolle im Lager, zeigt die Liste „Rolle für …“ den Hinweis „Die Rolle muss erst ins Lager“ mit dem Knopf **Rolle einbuchen**; er öffnet das Lager.
- **Wechsel von Hand bleibt:** Hast du die Rolle in der App gewechselt, legt der Chip-Abgleich die alte nicht wieder zurück, solange der Drucker im Fach denselben Chip meldet (Funktion „AMS: Wechsel von Hand bleibt“, Standard an). Die Live-Ansicht übernimmt Änderungen innerhalb eines Taktes, auch wenn sie von einem anderen Gerät kommen. Das Fach „Spule am Drucker“ steht dort auch, wenn es leer ist; ein Tipp legt eine Rolle ein.
- Beim **Herausnehmen** ist „Danach gleich eine neue Rolle in dieses Fach legen“ angehakt. Dann kommt direkt die Auswahl.
- Ist ein Fach bei Drucker und App verschieden belegt (leer oder voll, anderes Material), ist es rot markiert. Die Ansicht zeigt den Rest, den du in der App eingetragen oder gebucht hast; eine neue Rolle zählt als voll. Das AMS schätzt ihn nur. Weichen beide deutlich ab, wählst du darunter „App-Wert behalten“ oder „AMS-Wert übernehmen“.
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

**Welche Rolle die App bucht:** Bei Bambu-Druckern zählt das Fach, das du beim Senden gewählt hast, auch wenn die Farbe von der Datei abweicht. Meldet der Drucker es nicht, bucht die App auf das Fach, aus dem er druckt, spätestens beim Ende des Drucks. Meldet er gar kein Fach, steht beim Druck „Rolle geraten“. Tippe dann unter <span class="ui">Drucker › Verlauf</span> auf den Druck und wähle die Rolle. Eine selbst gewählte Rolle ändert die App nicht. Hast du beim Senden ein anderes Fach gewählt, als in der Datei steht, bucht die App den Druck nach dem Ende auf die benutzte Rolle um. Mit einem nachgestellten Bambu-Drucker geprüft, an einem echten Gerät noch nicht.

**Gleicher Name, andere Datei:** Ein Bambu-Drucker nennt der App nur den Namen des Drucks. Darum vergleicht sie die geholte Datei vor dem Buchen mit der Restzeit und der Schichtzahl, die der Drucker meldet. Die Restzeit zählt nur beim Tempo „Standard“. Passt die Datei nicht, holt die App die nächste passende. Gibt es keine, bucht sie nichts, schreibt das an den Druck und sucht während des Drucks ein paar Mal neu. Findet sie nichts, trägst du das Gewicht ein; die gemeldete Rolle ist vorgewählt. Solange der Drucker sich vorbereitet, wartet die App. Meldet er auch beim Drucken nichts Brauchbares, bucht sie nach fünf Minuten. An einem echten Gerät noch nicht geprüft.

**Rolle aus einem Druck nehmen:** Steht im Druck eine Rolle, die du nicht benutzt hast, tippe daneben auf <span class="ui">Entfernen</span> und speichere. Das Filament geht zurück auf die Rolle. Trägst du 0 Gramm ein, passiert dasselbe.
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

**Datei holen** siehst du nur, wenn der Drucker die Druckdatei herausgibt: Bambu Lab, Klipper und OctoPrint, PrusaLink nur während des Drucks. Sonst erfasst du den Druck mit **Ohne Datei erfassen**.

Ein Druck, den du nicht erfassen willst, fliegt mit dem Papierkorb-Knopf (verwerfen) raus. Die rote Zahl am Reiter *Druck erfassen* zählt die Drucke vom Drucker, die noch zu erfassen sind. Ist vom Drucker nichts offen, steht dort nur eine kurze Zeile. Darüber listet „Schon gebucht“ die Drucke, die die App selbst gebucht hat und die noch laufen oder zu bewerten sind, ein Tipp führt in den Verlauf.

**Hotend beim Buchen:** Die App schlägt das Hotend vor, das am Platz der Datei sitzt. Meldet der Drucker die Seriennummer des Hotends (H2C), nimmt sie genau dieses, auch wenn mehrere gleiche Hotends im Wechsler stecken. Ist die Nummer noch keinem Hotend zugeordnet, sagt der Hinweis, welches dort saß.

### Selbst erfassen

Unter *Druck erfassen*, Abschnitt **Selbst erfassen**, geht es auch ohne Drucker-Verbindung: Druckdatei aus dem **Druckordner** wählen (Kapitel 10) oder eine **3MF-Datei** hochladen. Die App liest Gramm, Zeit und Farben aus der Datei. Du kannst auch alles von Hand eintragen. Hast du mehrere Drucker, wählst du aus, auf welchem der Druck lief. Drucke anderer Hersteller ohne Verbindung trägst du von Hand ein. Aus gelungenen Drucken mit echter Druckzeit lernt die App, wie weit die Zeit aus dem Slicer danebenliegt (ab drei Drucken, je Material). Erfasst du ohne Druck vom Drucker, bietet sie den Erfahrungswert zum *übernehmen* an.

**Ohne Gramm:** Speicherst du einen Druck, bei dem die Gramm fehlen, fragt die App nach. Sagst du Ja, speichert sie den Druck ohne Abbuchung. Hat ein Druck kein Filament abgebucht, zeigt der Verlauf oben **Ohne Gramm** mit der Anzahl. Tippe darauf. Mit **Filament nachtragen** wählst du Rolle und Menge, die App bucht sie von der Rolle ab, „Rückgängig“ bucht sie zurück. Ist nichts abzuziehen, tippst du auf **Braucht keins**. Liegt die Druckdatei noch in der App, schlägt **Gramm aus der Druckdatei** die Werte vor.

<figure class="desk"><img src="../booklets/images/desk-step-nograms.jpg" alt="Bildschirmfoto (PC): Filter „Ohne Gramm“: Filament nachtragen oder „Braucht keins“"><figcaption><span class="chip">PC</span>Filter „Ohne Gramm“: Filament nachtragen oder „Braucht keins“</figcaption></figure>

**Druckdatei nachholen** (ab Werk aus, *Einstellungen › Funktionen*): Am Druck ohne Gramm holt **Datei vom Drucker holen** die Datei von einem Bambu-, Klipper- oder OctoPrint-Drucker und vergleicht Name, Zeit, Platte und Dauer. Prüf Zeilen mit ⚠, bevor du buchst. Nicht an echtem Gerät geprüft.

**Testdruck und Abbruch:** Beim Erfassen oder später im Druck wählst du unter **Art** *Testdruck* oder *Absichtlich abgebrochen*. Solche Drucke zählen in keiner Quote, Filament und Kosten bucht die App trotzdem.

**Grenzen und Doppelklick:** Mengen liest die App wie Beträge („1.000“ = 1000 g); Unlesbares wird abgelehnt statt still als 0 gebucht. Erlaubt sind höchstens 20 kg je Rolle (über alle Positionen), eine Druckzeit bis 30 Tage, höchstens 10 000 Kleinteile, ein Name bis 200 Zeichen und ein Datum bis höchstens morgen. Dieselben Grenzen gelten, wenn du einen Druck im Verlauf änderst. Einen älteren Eintrag darüber kannst du weiter bearbeiten, solange du den Wert selbst nicht anfasst. Kommt dieselbe Eingabe kurz hintereinander zweimal an (Doppelklick), bucht die App nur einmal. Der zweite Versuch meldet „Das wurde gerade schon gebucht …“; dann erst in der Liste nachsehen.

### Wofür war der Druck?

Jeder Druck ist zunächst privat (nur Kosten). Gehört er zu einem Projekt, wählst du es beim Erfassen. Die Projekte stehen von A bis Z. Ab zehn Projekten steht darunter ein Suchfeld: Tipp ein paar Buchstaben ein und tipp den Treffer an. **Für Druckwunsch** verbindet den Druck mit dem Wunsch eines Gasts: Der Druck kommt ins Projekt des Wunsches, auch ein Fehldruck. So steht am Wunsch, was er bisher gekostet hat (Kapitel 14). Ein Wunsch darf aus mehreren Drucken bestehen; als gedruckt gilt er mit dem Haken „Wunsch ist fertig“ oder wenn alle Teile gezählt sind. Gibst du beim Erfassen „Teile auf der Platte“ an, zählt die App die guten Teile am Wunsch mit. Den Haken setzt du auch nachträglich im Verlauf (Druck antippen). Nur bei „Ich verkaufe“ gibt es den Zweck „Verkauf“: Dann kommt die Marge drauf, die des Projekts, sonst die aus <span class="ui">Einstellungen › Preise für die Berechnung › Marge bei Verkauf</span>, und der Verkaufspreis („VK“) steht beim Druck. Den Zweck änderst du auch später: <span class="ui">Drucker › Verlauf</span>, Druck antippen, Feld *Zweck*. Im Preisvorschlag des Projekts rechnet die App die Kosten aller Drucke und die Marge nur auf die Verkaufs-Drucke.

<!--{div .pair style="grid-template-columns:1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-history.jpg" alt="Bildschirmfoto (PC): Verlauf: Drucke, Kosten, Fehldruck-Quote" style="max-height:95mm"><figcaption><span class="chip">PC</span>Verlauf: Drucke, Kosten, Fehldruck-Quote</figcaption></figure>

<!--{/div}-->

### Rückverfolgung je Teil

Im Dialog eines Drucks öffnet **Rückverfolgung** eine Seite mit Drucker, Rollen samt Charge, Kauf und Trocknung, Düse, Platte, Wartung vor dem Druck, Projekt und Person. Du kannst sie als Text kopieren (Funktion „Rückverfolgung je Teil“).

### Druckstatistik

*Mehr › Auswertung › Druckstatistik*, jeder Reiter einzeln abschaltbar:

- **Zeitraum**: Säulen je Tag, Monat oder Jahr, wahlweise für einen Drucker. Oben wählst du den **Zeitraum**: *Aktueller Monat*, *Letzter Monat*, *Letzte 6 Monate* (Vorgabe), *Letzte 12 Monate*, ein *Jahr* (dann auch ein einzelner Monat daraus) oder *Alles*. Die Wahl gilt auch für *Ausgaben & Verbrauch* und *Ausgaben* (Kapitel 15). Über den Säulen stehen dieselben Zahlen mit Vergleich wie dort. Offene Projekte, Warteschlange und Lagerbestand findest du unter *Heute* am Ende der Seite.
- **Drucker im Vergleich** (Reiter *Drucker & Fehldrucke*): Sobald du ein Projekt als bezahlt markierst, steht dort die Spalte „Gewinn“. Die App nimmt den Erlös ohne MwSt. und zieht davon Verkaufskanal-Gebühr und Verpackung ab. Mit Rechnung zählen die Beträge, die darauf stehen. Ohne Rechnung nimmt sie die Verpackung vom Projekt und den Gebührensatz, der galt, als du es als bezahlt markiert hast. Für Projekte, die du vor diesem Update abgehakt hast, gilt der heutige Satz. Den Rest verteilt sie nach Kosten auf deine Drucke und die Teile, die du aus dem Bestand genommen hast. Der Anteil der Bestandsteile gehört zu keinem Drucker. Fehlen ihre Kosten, zählt das ganze Projekt bei keinem Drucker. Von jedem Anteil zieht sie die Druckkosten ab. Arbeit und Zubehör zieht sie nicht ab.
- **Sterne am Druck:** Im Dialog eines Drucks (*Drucker › Verlauf*, Druck antippen) vergibst du 1 bis 5 Sterne. Die Liste zeigt sie in der Zeile. Über der Liste filterst du nach Mindeststernen und nach Material und Farbe, zum Beispiel „PETG Weiß“ ab 4 Sternen. Unter *Einstellungen › Funktionen* („Drucke mit Sternen bewerten“) schaltest du das ab.
- **Galerie** der fertigen Drucke: alle Fotos vom Druckende, filterbar nach Projekt und Material, auf Wunsch <i>nur gelungene</i>. Auch der Druck-Verlauf zeigt das Foto vom Druckende (sonst die Vorschau aus der Datei).
- **Modelle:** Verlauf je Modell („Nochmal drucken“, wie oft, gelungen, Gramm, Kosten, mit welcher Rolle) und ein **Druckprofil** je Modell: Rolle, Platte, Temperaturen und Notizen, die funktionieren.
- **Drucker &amp; Fehldrucke:** Kosten je Stunde und kg, Fehldrucke, Auslastung, Druckzeit gegenüber dem Slicer, verbrauchte Lebensdauer, und welche Sorten am häufigsten Fehldrucke haben.
- **Je Person** (Funktion „Verbrauch je Person“, ab Werk aus, mit „Für Freunde und Bekannte“ an): Drucke, Filament und Kosten je Person.

### Spülung und Wischturm

Die Funktion ist ab Werk aus: *Einstellungen › Funktionen › Spülung und Wischturm*. Beim Erfassen liest die App aus der Druckdatei, wie viel Filament in Farbwechsel und Wischturm ging, und zeigt Gramm und Euro je Monat, Drucker und Material, im Rückblick und in der CSV. Fehlen die Angaben in der Datei, steht „nicht bekannt“, und du kannst die Gramm eintragen. ⚠ Nicht mit echten Druckern geprüft.

### Etikett fürs fertige Teil

Im Druck **Etikett fürs Teil**: ein QR-Aufkleber (Papier wählbar) mit Name, Material, Farbe, Datum, Düsentemperatur und Druckplatte. Wer ihn scannt, landet direkt bei diesem Druck. Das hilft bei Ersatzteilen, die du später nachdrucken willst.

<!--{/section}-->

<!--{section .kap #k10}-->

<!--{div .keep}-->

## 10. Druckordner, Warteschlange und Druckarchiv

<!--{.lead}-->
Die Warteschlange sagt dir, was als Nächstes gedruckt wird und auf welchem Drucker. Mit zwei Druckern hilft das mehr als mit einem.

- Je geplantem Druck zeigt sie, welcher Drucker die nötigen Farben gerade geladen hat und wann er dort ungefähr fertig wäre. Ist der Druck gedruckt, hakt sie ihn selbst ab.
- **Im Slicer öffnen** öffnet eine geslicte Datei fertig in Bambu Studio, OrcaSlicer oder PrusaSlicer. Danach tippst du auf „Drucken“. Der Link gilt 30 Minuten und nur für diese Datei.
- **Geslicte Datei hochladen** (oben in der Warteschlange) nimmt `.3mf`, `.gcode` und `.bgcode` direkt an. Legst du Dateien in den Ordner **Warteschlange** im Druckordner, holt die App sie in etwa 30 Sekunden. Kann sie eine Datei nicht lesen, hängt sie `.fehler` an den Namen und meldet es.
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

- Je Druck: Anzahl, Zeit, benötigte Materialien und Farben, dazu der empfohlene Drucker und zwei Knöpfe. Die anderen Drucker, Priorität, Pfeile, Datei, Schichten, Material, Hinweise und Entfernen findest du unter **Drucker, Reihenfolge und mehr**, dort auch die Schritte zum Rollentausch.
- Je Drucker: ✓ *alles geladen, kann los*, ✓ *Filament da, druckt gerade noch*, *läuft gerade (63 %)*, *Drucker pausiert*, *Drucker meldet einen Fehler* oder ✗ *fehlt: PETG*. Ist der Drucker aus und keine passende Rolle eingetragen, steht dort *Stand unbekannt*.
- **Passender Drucker:** Die App prüft auch die Düse (Datei gegen verbaute Düse) und empfiehlt je Eintrag einen Drucker. Oben steht, wann alles Geplante ungefähr fertig wäre.
- **Drucker fest zuordnen:** Du kannst einen Eintrag an einen Drucker binden (nächster Abschnitt).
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

<!--{div .step}-->

### Einen Eintrag an einen Drucker binden

Hast du mehrere Drucker, öffnest du am Eintrag *Drucker, Reihenfolge und mehr* und tippst unter einem davon auf *Hier einplanen*. Ab sechs Druckern stehen die passenden offen, den Rest klappst du unter *weitere Drucker* auf.

Vorschlag, Plan, Zeitleiste und *Nächster Druck* richten sich dann danach.

Passt der Drucker nicht (zum Beispiel Düse oder Filament), nennt die App die Gründe und speichert erst, wenn du zustimmst. Ist der Drucker abgeschaltet oder nicht verbunden, plant die App den Eintrag nicht ein.

Mit *Zuordnung lösen* gibst du ihn wieder frei. Die App startet dabei keinen Druck.

<figure class="desk"><img src="../booklets/images/desk-step-queue-pin.jpg" alt="Bildschirmfoto (PC): Fest zugeordnet: lösen oder beim anderen Drucker einplanen"><figcaption><span class="chip">PC</span>Fest zugeordnet: lösen oder beim anderen Drucker einplanen</figcaption></figure>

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

### Bett ist leer: wofür dein Haken gilt

Dein Haken gilt für den Drucker, wie er beim Öffnen des Fensters war. Läuft danach etwas auf ihm, auch direkt am Gerät gestartet, oder war er zwischendurch nicht verbunden, startet die App nicht. Sie nennt den Grund. Prüf das Bett, hake neu an und sende noch einmal. Das gilt für jeden Start aus der App. *Nur hochladen* braucht diese Prüfung nicht. Lade nach dem Update offene Seiten neu, eine alte Seite kann keinen Druck mehr starten.

### Mehrere Drucker auf einmal starten

Ab Werk aus: *Einstellungen › Funktionen › Mehrere Drucker auf einmal starten*. Du brauchst die Warteschlange und *Datei direkt an Klipper, OctoPrint, PrusaLink senden* oder *Datei an Bambu senden und starten*. Tippe in der Warteschlange auf **Mehrere starten**. Die App schlägt jedem freien Drucker einen Eintrag vor: Eine feste Zuordnung geht vor, dann zählen Eile und Termine. Kein Eintrag und keine Rolle landet auf zwei Druckern. Stehen von einem Eintrag mehrere Stück an, startet je Reihe eines davon. Geh zu jedem Drucker, sieh dir das Bett an und hake *Bett ist frei* an. Ohne Haken startet der Drucker nicht. Wähle den Abstand zwischen zwei Starts und bestätige *auf eigene Gefahr*. Die App startet mit Nivellierung und ohne Zeitraffer.

<figure class="desk"><img src="../booklets/images/desk-step-batch-start.jpg" alt="Bildschirmfoto (PC): Mehrere starten: je Drucker ein Haken „Bett ist frei“"><figcaption><span class="chip">PC</span>Mehrere starten: je Drucker ein Haken „Bett ist frei“</figcaption></figure>

Vor jedem Start prüft die App noch einmal. Hat sich etwas geändert, etwa eine Rolle, eine neue Warnung, eine Sperre oder ein Defekt, startet dieser Drucker nicht und die App nennt den Grund. Die anderen laufen weiter. Eine Bestätigung hält zwei Stunden. Wartet die Reihe länger, etwa wegen der Heiz-Warnung, startet die App den Rest nicht. Mit **Rest abbrechen** stoppst du alle, die noch warten. Nach einem Neustart des Servers startet die App nichts von selbst. Nicht an echten Druckern geprüft.

### Schichtvorschau

Bei einer geslicten Datei (.gcode, .gcode.3mf) tippst du auf **Schichten**, in der Warteschlange, der Modell-Bibliothek oder im Druckarchiv. Du siehst eine Schicht von oben. Mit dem Regler oder ‹ › wechselst du die Schicht, mit zwei Fingern oder dem Mausrad zoomst du. Unter *Farbe* wählst du Filament oder Art der Bahn (Wand, Füllung, Stütze, Primetower), sofern die Datei die Arten nennt. *Leerfahrten* blendet die Wege ohne Material ein. Große Dateien brauchen beim ersten Öffnen etwas Zeit. Die Ansicht prüft nichts, binären G-Code (.bgcode) zeigt sie nicht. Ausschalten kannst du sie unter *Einstellungen › Funktionen*. Mit echten Dateien aus den Slicern ist sie noch nicht erprobt.

<figure class="desk"><img src="../booklets/images/desk-step-layers.jpg" alt="Bildschirmfoto (PC): Schichtvorschau einer geslicten Datei"><figcaption><span class="chip">PC</span>Schichtvorschau einer geslicten Datei</figcaption></figure>

### Warteschlange: Stückliste, Termine, Rollentausch, Ruhezeiten, Sonnenstrom

- **Stückliste je Projekt:** geplante Dateien mit Anzahl, etwa „7 von 14 Teilen fertig“. Gezählt werden Abgehaktes und gelungene Drucke im Projekt mit passendem Namen.
- **Liefertermin je Projekt:** Die App erinnert ab 2 Tagen vor dem Termin und danach, solange etwas offen ist. Sie erinnert früher, wenn die restliche Druckzeit mehr als 60 % der Zeit bis zum Termin braucht.
- **Rollentausch vor dem Druck:** Fehlt eine Farbe im AMS, schlägt die Warteschlange die passende Rolle aus dem Lager vor und nennt das Fach, das dafür frei werden kann. Verliehene Rollen schlägt sie nicht vor. Liegt keine passende Rolle im Lager, sagt sie nur das.
- **Ruhezeiten je Drucker** (*Einstellungen › Drucker &amp; AMS*; mit anderen Druckern als Bambu: *Drucker &amp; Mehrfarb-Einheiten*): Zeiten, in denen nicht gedruckt werden soll. Der Zeitplan meidet sie. Passt ein Druck in keine Lücke dazwischen, plant die App ihn direkt nach der nächsten Ruhezeit und schreibt „läuft in die Ruhezeit“ dazu. Beim Druckstart in der Ruhezeit kommt ein Hinweis.
- **Drucken mit Sonnenstrom:** Der Zeitplan zeigt, wie viel eines langen Drucks in die Sonnenstunden fällt, und schlägt einen besseren Start vor.

### Vorschlag, Zeitleiste, Druckplatte, Nachdruck

- **Nächster Druck** (Funktion „Nächsten Druck vorschlagen“, ab Werk aus): Ist ein Drucker fertig, nennen Druckerseite, Warteschlange und Startübersicht den passenden Eintrag mit Grund. Du startest ihn selbst und bestätigst, dass das Druckbett leer ist. *Anderen vorschlagen* zeigt den nächsten, *Heute nicht mehr* blendet den Vorschlag bis morgen aus. Nach einem Fehldruck erfasst und bewertest du erst den Druck.
- **Zeitleiste je Drucker** (ab Werk aus): Je Drucker eine Zeile mit dem laufenden Druck und den geplanten Einträgen. ◆ markiert den Termin. Passt ein Termin nicht, steht das am Eintrag. Unter den Balken klappst du den *Plan als Liste* auf, dort stehen auch die Einträge unter *Nicht eingeplant*. Ein Tipp springt zur Karte. Die Zeitleiste startet nichts, und auf defekten oder stummen Druckern plant der Zeitplan nicht mehr. ⚠ Nicht mit echten Druckern geprüft.
- **Frage nach der Druckplatte:** Nennt die geslicte Datei einen Plattentyp, fragt die App vor *An … senden*, ob diese Platte drauf liegt. Du kannst die Frage unter *Funktionen* abschalten. Das Fenster zeigt auch fällige Wartung.
- **Fehlende Teile nachdrucken** (ab Werk aus): War ein Druck teilweise gut oder ein Fehldruck, fragt die App nach dem Bewerten, ob du nachdrucken willst. Die Datei druckt die ganze Platte; brauchst du nur die fehlenden Teile, slicst du sie neu. Die App startet nichts. Mit *Nicht nachdrucken* zeigt ein Druckwunsch nur die Teile als gedruckt, die es gibt (zum Beispiel 7 von 10), abschließen kannst du ihn trotzdem. Ist gar kein Teil gedruckt, bleibt der Wunsch angenommen: Plane ihn neu ein oder lehne ihn ab. Löschst du den Fehldruck oder bewertest ihn auf gut, zählen die Teile wieder. Nimmst du einen Nachdruck aus der Warteschlange, fragt die App noch einmal: bei einem Druckwunsch immer, sonst nur, wenn der Druck höchstens 14 Tage alt ist. Löschst du den Fehldruck oder bewertest du ihn auf gut, verschwindet auch ein Nachdruck, der noch nicht begonnen hat.
- **Für den Vorrat:** Mit *Fertige Teile* (Kapitel 6) ordnest du einen Druck beim Erfassen einem Produkt zu.

### Misslungenes Teil abwählen

Funktion „Misslungenes Teil abwählen“ (ab Werk aus). Löst sich ein Teil von der Platte, druckt der Rest weiter:

1. Tipp während des Drucks auf der Druckerseite auf **Misslungenes Teil abwählen**.
2. Wähle das Teil im Bild oder in der Liste.
3. Tipp auf **Abwählen** und bestätige die Rückfrage. Rückgängig machen kannst du das nicht.

Ein Teil muss übrig bleiben. Soll alles weg, brich den Druck ab. Du brauchst einen Bambu-Lab-Drucker, der die Funktion meldet, oder Klipper mit `exclude_object`, dazu eine Datei mit beschrifteten Objekten. Nicht an echten Druckern geprüft.

<!--{div .pair style="grid-template-columns:80mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-skip-part.jpg" alt="Bildschirmfoto (PC): Das misslungene Teil wählen"><figcaption><span class="chip">PC</span>Das misslungene Teil wählen</figcaption></figure>

<!--{/div}-->

### Wunschtexte und Nummern je Stück

Funktion „Wunschtexte und Nummern je Stück“ (ab Werk aus), zum Beispiel für Namensschilder oder nummerierte Teile. Tipp in der Warteschlange am Eintrag auf **Wunschtext oder Nummern** und schreib je Stück eine Zeile. Für laufende Nummern trägst du die erste ein, etwa VS-001, dazu die Anzahl, und tippst auf **Nummern eintragen**. Nach dem Speichern hakst du im selben Fenster ab, was fertig ist.

Hast du beim Einlesen von Shop-Bestellungen die Käuferdaten übernommen, stehen die Texte des Käufers im Fenster und du holst sie mit **Übernehmen**. Der Auftragszettel druckt die Texte mit Kästchen. Konten ohne Zugriff auf Kundendaten sehen sie nicht.

<!--{div .pair style="grid-template-columns:90mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-piece-texts.jpg" alt="Bildschirmfoto (PC): Ein Text je Stück, Fertiges abgehakt"><figcaption><span class="chip">PC</span>Ein Text je Stück, Fertiges abgehakt</figcaption></figure>

<!--{/div}-->

### Ans Lüften erinnern

Bei ABS, ASA, HIPS, PC und PA steht vor dem Start und in der Bediener-Ansicht „Raum lüften oder Filter einschalten“. Mit ✕ schließt du den Hinweis für diesen Druck. Er ersetzt keine Lüftung und nennt keine Grenzwerte. Den Schalter „Ans Lüften erinnern“ findest du bei den Funktionen.

### Datei an Bambu senden und starten

<!--{div .tip .warn tight}-->
**⚠ Auf eigene Gefahr, an keinem echten Drucker erprobt:** Bambu dokumentiert das Starten über das Heimnetz **nicht offiziell**. Ein Firmware-Update kann es jederzeit ändern. Nutze es nur bei freiem Druckbett und bleib in der Nähe, bis die erste Schicht liegt. Die Nutzung erfolgt auf eigene Gefahr; die Software wird ohne Gewähr bereitgestellt. Einzelheiten zur Haftung stehen in der Lizenz und im Haftungshinweis.
<!--{/div}-->

- Funktion „Datei an Bambu senden und starten“ einschalten (Standard aus). Sie geht **nur zusammen mit der Live-Steuerung**.
- In der Warteschlange **An … senden**: Die App lädt die geslicte `.gcode.3mf` per FTPS (verschlüsselte Dateiübertragung) auf die SD-Karte des Druckers und startet sie mit der Platte aus der Datei.
- Die Filamente ordnet die App den AMS-Fächern nach Material und Farbe zu. Liegt dieselbe Farbe zweimal im AMS, nimmt die App die Rolle, deren Rest reicht, und davon die mit dem kleineren Rest. Das Sende-Fenster nennt die Fächer und sagt, wenn eine Rolle knapp ist. Fehlt ein Filament, startet die App **nicht**.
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
- Unten die **Summe je Shop inkl. Versand** und „noch … bis versandfrei“, darunter die Erklärung der Preis-Ampel.
- Am Handy tippst du zuerst auf *Auf den Einkaufszettel* (beim Wunschzettel *Auf den Wunschzettel*). Darunter erscheinen die Wege auf den Zettel.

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
- **Eigene Art** (nur Filament, wenn du eigene Arten nutzt): Beim Einbuchen geht sie auf die Rolle über.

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

Ohne Mindestbestand im Steckbrief erinnert die App nicht ans Nachkaufen. Ist so eine Sorte aufgebraucht, steht sie 90 Tage lang im Bestellvorschlag unter *Aufgebraucht, ohne Mindestbestand*, mit *+ Einkaufszettel* und *Nicht mehr bestellen*. Die Kachel *Nachbestellen* auf der Startübersicht nennt die Zahl.

Willst du eine Sorte nicht mehr kaufen, tippe an ihr auf *Nicht mehr bestellen*. Der Knopf steht auch am Hinweis unter *Wartet auf dich*. Die App schlägt die Sorte dann nicht mehr vor und meldet auch ihren Mindestbestand nicht mehr. Benennst du die Farbe, den Hersteller oder das Material um, bleibt die Markierung. Deine Rollen bleiben im Lager. Zurück geht es unten im Bestellvorschlag mit *Wieder vorschlagen*.

Die 21 Tage sind der Vorlauf aus *Einstellungen › Einkauf &amp; Bestellwesen*. Du kannst ihn je Sorte und je Händler ersetzen. Trage an der Sorte im Steckbrief die **Lieferzeit** in Tagen ein. Für einen Händler schreibst du unter *Einstellungen › Einkauf & Bestellwesen* eine Zeile wie „Bambu Lab Shop: 5“. Es gilt zuerst die Sorte, dann der Händler mit dem besten letzten Preis, zuletzt der Vorlauf.

### Farb-Alarm

Unter *Einkauf › Farb-Alarm* (nur Admin) legst du fest, ab welcher Menge die App bei einem Material in einer Farbe warnt, in Gramm oder Rollen. Sie zählt alle Hersteller, Ware unterwegs und den Einkaufszettel mit. „PLA“ zählt PLA Matte und PLA+ mit, PLA CF nicht. Fehlt etwas, steht es im Bestellvorschlag und unter *Wartet auf dich*. Eine Sorte, die du nicht mehr bestellst, nennt er dabei nicht.

<figure class="desk"><img src="../booklets/images/desk-color-alarm.jpg" alt="Bildschirmfoto (PC): Fenster Farb-Alarm mit einem Alarm für schwarzes PLA" style="max-height:105mm"><figcaption><span class="chip">PC</span>Farb-Alarm</figcaption></figure>

### Einkaufspreise mit oder ohne MwSt.

Ziehst du Vorsteuer ab, schalte unter <span class="ui">Einstellungen › Funktionen › Einkauf</span> *Einkaufspreise mit oder ohne MwSt.* ein. Bist du Kleinunternehmer oder druckst du privat, lass den Schalter aus.

- **Eintragen:** Neben jedem Kaufpreis wählst du *mit MwSt.* oder *ohne MwSt.* und den Satz. Die App zeigt dir den anderen Betrag. Als bezahlt gilt der Betrag mit MwSt.
- **Rechnen:** Unter <span class="ui">Einstellungen › Einkauf &amp; Bestellwesen › Preisprüfung und MwSt.</span> legst du fest, mit welchem Preis die App Druckkosten, Restwert und Preis je kg rechnet. Fertige Drucke, Rechnungen und Belege ändern sich nicht.
- **Alte Preise:** Die App rechnet sie nicht um. An derselben Stelle kennzeichnest du sie gesammelt. Sieh dir vorher die Vorschau an. Wählst du *ohne MwSt. eingetragen*, steigen die bezahlten Beträge. Die letzte Sammeländerung kannst du zurücknehmen.
- **CSV:** Export und Import führen Art, Satz und Netto-Betrag mit.

<!--{div .pair style="grid-template-columns:105mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-vat-price.jpg" alt="Bildschirmfoto (PC): Der Preis mit MwSt. und Satz"><figcaption><span class="chip">PC</span>Der Preis mit MwSt. und Satz</figcaption></figure>

<!--{/div}-->

<!--{div .pair style="grid-template-columns:110mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-vat-settings.jpg" alt="Bildschirmfoto (PC): Einstellung mit Vorschau für alte Preise"><figcaption><span class="chip">PC</span>Einstellung mit Vorschau für alte Preise</figcaption></figure>

<!--{/div}-->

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

<!--{div .step}-->

### Dateien hineinbringen

Zieh deine Dateien in die Bibliothek oder wähle sie, und vergib gleich Schlagworte.

- **STL, 3MF, OBJ** bekommen Vorschau und 3D-Ansicht. **STEP, SCAD, F3D** bewahrt die App nur auf.
- Leere Dateien, abgeschnittene 3MF-Dateien und abgeschnittene binäre STL-Dateien nimmt die Bibliothek nicht an.
- Eine Datei darf höchstens 1 GB groß sein. Plan für die Bibliothek 20 bis 50 GB freien Speicher ein.

<figure class="desk"><img src="../booklets/images/desk-step-library-upload.jpg" alt="Bildschirmfoto (PC): Bibliothek mit Ablagefeld, Filtern und Vorschaubildern"><figcaption><span class="chip">PC</span>Bibliothek mit Ablagefeld, Filtern und Vorschaubildern</figcaption></figure>

<!--{/div}-->

- **Ordner „Bibliothek“ im Druckordner:** Dort gespeicherte Dateien holt die App in der Regel innerhalb einer Minute, Unterordner werden zu Ordnern in der Bibliothek. Unter Windows geht es auch direkt im gewählten Bibliotheksordner (lose Dateien und Unterordner mit Namen, die Nummern-Ordner verwaltet die App).
- **Downloads von MakerWorld:** Wähle das Profil für deinen Drucker und speichere die 3MF dort hinein. Titel, Ersteller, Lizenz und Profil übernimmt die App aus der Datei (ein direkter Download aus der App ist bei MakerWorld nicht möglich).
- **Vorhandene Sammlung:** Unter *Einstellungen › Modell-Bibliothek* **verknüpfst** du einen Ordner, auch auf dem NAS (Dateien bleiben dort, ein Kettenzeichen markiert sie), oder **übernimmst** ihn (kopieren). Dort änderst du auch den Ablageort (Heft „Installation und Einrichtung“, Kapitel 20).

### Ordnen

- **Ordner** gehen bis 15 Ebenen tief (z. B. *Werkstatt › Projekt X › Teile*), oben steht die Pfadleiste, Unterordner sind Kacheln. *＋ Ordner* legt einen an, in einem Ordner heißt der Knopf *＋ Unterordner*. Im Modell-Dialog wählst du den Ordner (auch „Neuer Ordner …“ mit `/` für Unterordner).
- **Neu:** Neue Modelle tragen **NEU**, der Filter *Neu* zeigt sie zum Verschlagworten und Einsortieren. Nach *Speichern* sind sie eingeordnet. Sortieren kannst du nach Datum, Name oder Größe.
- **Mehrere auf einmal:** *Auswählen*, Modelle antippen, dann *Verschieben*, *Schlagwort*, *Gesehen* oder *Löschen*.
- Die Bibliothek zeigt zuerst 100 Modelle, *Weitere Modelle laden* holt die nächsten. Suche und Filter finden auch Modelle, die noch nicht zu sehen sind.

<!--{div .step}-->

### Ansehen und nutzen

Tippe ein Modell an. Die 3D-Ansicht drehst du durch Ziehen und zoomst mit Rad oder zwei Fingern. „Als Vorschaubild“ speichert die aktuelle Ansicht.

- Je Modell: Maße in mm, Dreiecke, Quelle (z. B. MakerWorld-Link) und Notiz. Aus dem Druckarchiv kommt dazu, wie oft du es gedruckt hast und was es im Schnitt kostete.
- **In den Druckordner** legt die Datei in den Ordner „Drucke“, von dort öffnest du sie im Slicer. Liegt dort schon eine andere Datei mit diesem Namen, bekommt die neue eine Zahl (auch im Druckarchiv).
- Geslicte Dateien (.gcode.3mf) gehen mit **In die Warteschlange** direkt dorthin (Reiter *Drucker › Warteschlange*).

<figure class="desk"><img src="../booklets/images/desk-step-library-model.jpg" alt="Bildschirmfoto (PC): Ein Modell mit 3D-Ansicht"><figcaption><span class="chip">PC</span>Ein Modell mit 3D-Ansicht</figcaption></figure>

<!--{/div}-->

- **Vorschaubild:** aus der 3MF (Bambu Studio/Orca/Prusa) oder einmal im Browser gerendert. Ist eine Datei entpackt größer als 200 MB, gibt es keine 3D-Ansicht, öffne sie im Slicer.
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
1. Voraussetzung ist der **Gast-Zugang** (Anleitung `OPERATION.md`):
   - Linux und Proxmox: `GATEWAY_ENABLED=1` in `gateway.env` (Ordner `/var/lib/layerholm-gateway`) und `systemctl enable --now layerholm-gateway`, bei einer neuen Installation `WITH_GATEWAY=1 bash install.sh`.
   - Windows: das Setup noch einmal starten und die Aufgabe „Gast-Zugang einrichten“ wählen.
   - Docker: `GATEWAY_ENABLED: "1"` in der `docker-compose.yml`, Port 3100 freigeben, Container neu starten.
   - Home Assistant: bei Layerholm unter den Apps (früher Add-ons) die Option `guest_gateway` (vorher `gast_pforte`) einschalten, Port 3100 freigeben, Add-on neu starten.
   - Auch ohne Gast-Zugang bekommst du zu gespeicherten Gästen die Auskunft und kannst sie löschen. Unter Linux verbindet sich die App innerhalb weniger Sekunden mit dem eingeschalteten Gast-Zugang.
1. <span class="ui">Mehr › Gäste</span>: **Adresse des Gast-Zugangs** eintragen (ohne Pfad), Namen, Gültigkeit und Kontodauer wählen, einladen.
1. Link sofort kopieren und schicken. Er wird **nur einmal angezeigt**, gilt **einmal** und ab Werk **7 Tage**.
1. **Link verloren?** Solange der Gast „Eingeladen“ ist: **Neuen Link schicken**. Der alte gilt dann nicht mehr.
1. **Passwort oder Authenticator verloren?** Mit der Funktion „Gast-Zugang: Anmeldung zurücksetzen“ gibt es **Zugang zurücksetzen**: ein Link für 24 Stunden, den du selbst weitergibst.
1. **Gast sperren:** **Sperren**. Ist der Gast-Zugang nicht erreichbar, gilt die Sperre erst, wenn er wieder da ist.
1. Dein Freund öffnet den Link und legt ein **Konto mit eigenem Passwort** an.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-guests.jpg" alt="Bildschirmfoto (PC): Mehr › Gäste: Zugang von außen" style="max-height:120mm"><figcaption><span class="chip">PC</span>Mehr › Gäste: Zugang von außen</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-guests.jpg" alt="Bildschirmfoto (Handy): Gäste" style="max-height:120mm"><figcaption><span class="chip m">Handy</span>Gäste</figcaption></figure>

<!--{/div}-->

<!--{.small}-->
Unter *Anmeldeseite für Gäste* steht die feste Adresse mit `/guest`, ältere Fassungen nutzen `/gast`.

<!--{.small}-->

<h3>2. Was der Gast sieht</h3>

<!--{div .pair .mobs style="grid-template-columns:55mm 55mm 1fr;align-items:start"}-->

<figure class="mob"><img src="../booklets/images/mob-guest.jpg" alt="Bildschirmfoto (Handy): Wünsche" style="max-height:100mm"><figcaption><span class="chip m">Handy</span>Wünsche</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-guest-new.jpg" alt="Bildschirmfoto (Handy): Neuer Wunsch" style="max-height:100mm"><figcaption><span class="chip m">Handy</span>Neuer Wunsch</figcaption></figure>

<!--{.small style="margin-top:6mm"}-->
Links ein Wunsch mit Rückfrage, rechts ein neuer Wunsch.

<!--{/div}-->

<ul>
    <li>Der Gast sieht den Namen deiner Werkstatt und die Karte <b>Was darf es sein?</b>, nichts von Lager, Druckern oder Einstellungen.</li>
    <li><b>Neuer Wunsch</b> in vier Schritten: Was, Farben und Anzahl, Material (oder beraten lassen), Notiz. Der Entwurf bleibt bis zu 30 Tage im Browser.</li>
    <li><b>Dateien</b> (3MF, STL): Funktion „Gast-Zugang: Modelle der Gäste“ (ab Werk aus) und <code>GATEWAY_FILES=1</code>. Gäste sehen die Datei danach nicht mehr. Dateien ohne Virenscan öffnet nur der Admin nach Bestätigung.</li>
    <li>Vor dem Annehmen kann der Gast ändern oder zurückziehen, danach nur zurückziehen, solange nichts fertig ist. Gelöscht wird dabei nichts.</li>
    <li>Unter <b>Mein Konto</b>: Passwort, <b>Zwei-Faktor-Anmeldung</b>, <b>Meine Daten (Auskunft)</b>, Konto löschen.</li>
    <li>Zwei-Faktor richtet der Gast mit seinem Passwort, dem QR-Code und einem Code aus der Authenticator-App ein. Die Ersatzcodes sieht er nur einmal. Auf demselben Handy öffnet ein Knopf die App, <b>Schlüssel kopieren</b> nimmt den Schlüssel mit.</li>
    <li>Zum Wechseln oder Ausschalten braucht er zusätzlich einen Code oder Ersatzcode. Verlangt deine Schutzstufe Zwei-Faktor, kann er sie nicht ausschalten.</li>
  </ul>

<h3>3. Wünsche bearbeiten</h3>

- Eine **rote Zahl** bei „Druckwünsche“ zeigt Neues und Ungelesenes.
- Je Wunsch gibt es **Nachrichten**, als *Frage* oder *Info*.
- **API-Schlüssel und KI-Assistent** entscheiden bei Gäste-Wünschen nichts und schicken dem Gast nichts.
- **„Geändert“:** Der Gast hat etwas geändert. **✓ Gesehen** nimmt es aus der roten Zahl.
- **Annehmen** legt ihn in die Warteschlange (Kapitel 10), **Als Projekt annehmen** macht ein Projekt daraus. **Ablehnen** fragt nach, mit Grund für den Gast.
- **Teile ändern:** je Zeile Anzahl, Material, Farbe und Stand, bis der Gast abgeholt hat. Er sieht jede Änderung.
- **Gedruckt** setzt die Warteschlange von selbst, sonst setzt du es beim Erfassen („Für Druckwunsch“) oder mit dem Knopf.
- „Bisher gekostet“ am Wunsch siehst nur du.
- **Abholung** (Funktion, ab Werk aus): „Abholbereit“ mit Hinweis, Termin und Foto.
- **Termine:** **Fertig bis** setzt du am Wunsch. Der Gast sieht den Tag nicht; dafür gibt es den Stand-Link (Kapitel 16).
- **+ Wunsch eintragen** für Wünsche, die dich anders erreichen, auf Wunsch für einen Gast mit Konto (Funktion).
- Meldungen nennen nur den Anlass, keine Namen und keinen Inhalt.

- **An Abholung erinnern** (Funktion, ab Werk aus) meldet sich nach 7 Tagen bei dir, nicht beim Gast.

### Gäste verwalten

- **Dauerhaft** heißt: Das Konto läuft nie ab. Abgelaufene löscht der Gast-Zugang nach 30 Tagen.
- Die Fragen der **Materialberatung** änderst du mit der Funktion „Gast-Zugang: Katalog-Editor“.
- **Löschen** (durch dich oder den Gast) entfernt Konto, Wünsche, Dateien, Fotos und Nachrichten. Fertige Drucke bleiben ohne Namen und Dateien.
  - **Ausnahmen:** Auf Rechnungen bleibt der Name (Aufbewahrungspflicht), ebenso in deinen eigenen Notizen.
- Eine **Löschliste** (nur Nummer und Prüfwert) verhindert, dass eine alte Sicherung Gelöschte zurückholt.
- **Internetadressen** speichert der Gast-Zugang höchstens 7 Tage.

### Zugang von außen

Ab Werk nur aus dem Heimnetz; unter Docker und im Add-on kommt ab Werk niemand herein. Du wählst auf <span class="ui">Mehr › Gäste</span>:

- **Aus (nur Heimnetz):** die Vorgabe.
- **An, mit Zwei-Faktor (empfohlen).**
- **An, mit sicherem Passwort:** weniger sicher.

Von außen braucht es einen HTTPS-Proxy auf Port 443 (Heft „Installation und Einrichtung“, Kapitel 12). Die App selbst bleibt zu.

<!--{div .tip .warn tight}-->
**Erprobt** beim Autor mit echten Gästen (FRITZ!Box, Caddy, Mobilfunk). **Ungeprüft:** Fotos und Dateien echter Gäste, andere Router und Proxys. Lade zuerst nur Testgäste ein.
<!--{/div}-->

### Gäste, die auch Kunden sind

- Für Kunden schaltest du *Drucken für andere › Gäste sind auch Kunden (geschäftlich)* ein und trägst **Impressum** und **Datenschutzerklärung** ein.
- Der **Beispieltext** enthält Platzhalter. Er ist keine Rechtsberatung: Lass ihn prüfen.

<!--{div .tip .warn tight}-->
**Du bist verantwortlich:** Wer den Gast-Zugang betreibt, haftet für die Daten der Gäste, Impressum, Datenschutzerklärung und den Zugang von außen. Der Autor betreibt keinen und haftet nicht für deinen.
<!--{/div}-->

<!--{div .tip .warn tight}-->
**Daten deiner Freunde:** Du speicherst Namen, Nachrichten und Fotos anderer Menschen. Trage unter *Drucken für andere* Werkstatt und Datenschutz-Kontakt ein.

Der Datenschutzhinweis nennt Speicherfristen (Sicherungen rund 13 Monate), eingeschaltete Meldungsdienste, die beteiligten Dienste bei Zugang von außen und die Rechte der Gäste.

Lösche Konten, die du nicht brauchst. Verkaufst du, prüfe, ob der Hinweis reicht. Der Hinweis ist eine Vorlage für den privaten Rahmen. Welche Pflichten im Einzelfall gelten, kann die App nicht beurteilen. Keine Rechtsberatung.
<!--{/div}-->

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Neuer Link | Drei je Gast und Stunde, jeder steht im Protokoll, der Link selbst nicht. |
| Zugang zurückgesetzt | Bis der Gast den Link nutzt, gilt der alte Zugang. Danach ist er überall abgemeldet. |
| Gast zieht zurück | An Warteschlange, Projekt und Tafel steht „Gast hat zurückgezogen“. |
| Datei ohne Virenscan oder mit abgebrochener Prüfung | Gilt als nicht geprüft. *Nur ansehen* bekommt sie nur unter neutralem Namen. |
| Projekt am Wunsch | Ist der Wunsch gedruckt, springt das Projekt einmal auf „Fertig“. |
| Löschen: was wegfällt | Auch Sitzungen, Einladungen, Termine, ungedruckte Einträge der Warteschlange und Protokollzeilen mit dem Namen. |
| Gelöschter Gast: Drucke, Kosten, Verbrauch | Verlieren Namen, Wunschtext, Datei, Vorschau, Kamerafoto und Zeitraffer. |
| Gelöschter Gast: Dateikopien | Die App löscht ihre Kopien im Druckarchiv und Druckordner, wenn kein anderer Eintrag sie braucht. Geänderte und fremde Dateien bleiben. |
| Gast-Zugang beim Löschen nicht erreichbar | „Löschung steht aus“. Bis er wieder da ist, kann sich der Gast dort anmelden. |
| Gast löscht sich selbst | Du bekommst eine Meldung ohne Namen und Inhalt (abschaltbar). |
| Protokoll | Die App kürzt Internetadressen; beim Löschen eines Gasts verschwinden seine Einträge. |
| Impressum und Datenschutz | Der Gast-Zugang zeigt sie öffentlich unter `/imprint` und `/privacy-statement`. |
| Gast löscht sich, viele auf einmal | Höchstens 3 je Stunde, der Rest wartet, nichts verfällt. |
| Mehrere Farben je Wunsch | Abschaltbar unter *Einstellungen › Funktionen*. |
| Zugang lockern | Die Seite fragt nach. Ohne eigene Wahl ändert die App am Gast-Zugang nichts. |
| Zwei-Faktor übersprungen | Der Gast kommt nur im Heimnetz hinein. Dort richtet er sie unter *Mein Konto* ein. |
| Geschäftlicher Schalter aus | Der Gast-Zugang löscht Impressum und Datenschutzerklärung. |
| Einladungslink | Sichtbar nur direkt nach dem Anlegen. Gültigkeit wählbar: 1, 3, 7, 14 oder 30 Tage. |
| Entwurf eines neuen Wunschs | Abmelden und Absenden löschen ihn. |
| Dateien der Gäste prüfen | Der Gast-Zugang prüft mit ClamAV, wenn eingerichtet; die App prüft nach dem Abholen noch einmal. |
| Neue Zeile nach „Gedruckt“ | Der Wunsch springt auf „Angenommen“, das Projekt bleibt „Fertig“. Stell es selbst auf „In Druck“. |
| Zugang von außen aufbauen | Zwingend sind HTTPS-Proxy, Portfreigabe nur für Port 443, DynDNS-Name und Zertifikat: Heft „Installation und Einrichtung“, Kapitel 12, und `gateway/HTTPS-GUIDE.md`. |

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

- **Projekte**: Summe aller Drucke; bei „Ich verkaufe“ auch ein Preisvorschlag mit Marge. Große Listen laden seitenweise, die Suche läuft über alle Projekte. **Geplante Drucke** (Datei mit Anzahl): Die App prüft, ob das Filament für alles reicht, und setzt Fehlendes auf Wunsch auf den Einkaufszettel. Dafür zählt sie alle Rollen gleichen Materials und gleicher Farbe zusammen, ohne verliehene Rollen und Muster.
- **Für ein Projekt** (im Projekt unten der Knopf *Kalkulation*, bei „Ich verkaufe“ *Kalkulation / Angebot*; auch über *Mehr › Preis ausrechnen*): Stückzahl, eigene Arbeitszeit × Stundensatz, Extras (Verpackung, Versand) und, nur beim Verkaufen, Marge und MwSt. eintragen. Die App rechnet Selbstkosten, **Stückpreis** (auf Wunsch aufgerundet, z. B. auf 0,50 €) und Gesamtpreis. Grundlage sind die erfassten Drucke; solange noch nichts gedruckt ist, schätzt sie die Druckkosten aus den **geplanten Dateien** (Gramm und Zeit aus dem Slicer, Material zum Preis der passenden Rolle). Beim Verkaufen gibt *Angebotstext kopieren* einen kurzen Text ohne die eigenen Kosten, z. B. für eine Nachricht. Standard-Stundensatz und MwSt.: *Einstellungen › Preise für die Berechnung* (MwSt. 0 = Kleinunternehmer/privat).
- **Arbeitsschritte mit Zeit** (ab Werk aus): Erfasse mehrere Schritte, zum Beispiel „Lackieren“, 20 Minuten, 4 Mal. Die App zählt die Zeiten zusammen und rechnet mit deinem Stundensatz. Mit dem Häkchen darunter stehen die Schritte ohne Einzelbeträge auf Angebot und Rechnung.
- **Ausgaben & Verbrauch** (*Mehr › Auswertung*): Ausgaben nach Kategorie und im Zeitverlauf, Filament nach Material und Hersteller, Filament-Verbrauch, Druckkosten und Fehldrucke, „Wo hakt es?“ (Probleme, also Fehldrucke, Teilweise und Mängel, nach Druckplatte, Hotend und Material mit Grund). Druckstunden, Filament und Druckkosten je Monat stehen im Reiter *Druckstatistik*. Oben wählst du den **Zeitraum** (aktueller oder letzter Monat, letzte 6 oder 12 Monate, ein Jahr oder ein Monat, alles); er gilt gemeinsam für *Ausgaben & Verbrauch*, *Druckstatistik* und *Ausgaben* und wird gemerkt. Lagerbestand, Reichweite und Garantien zeigen immer den Stand von heute. **Diagrammart:** Unter *Ausgaben & Verbrauch* wählst du über jedem Diagramm *Balken*, *Linie*, *Fläche* oder, wo es um Anteile geht (Kategorien, Material), *Torte*. Tippst du auf einen Balken, einen Punkt oder ein Stück, steht der Wert darunter. Unter dem Diagramm gibt es die Werte als Tabelle. Die Wahl gilt je Diagramm und Konto und bleibt nach dem Neuladen.
- **Zahlen oben:** Ausgaben, Drucke, Druckzeit, gedrucktes Filament, Druckkosten und Erfolgsquote. Unter jeder Zahl liest du, wie sie sich gegenüber dem gleich langen Zeitraum davor verändert hat. Läuft dein Zeitraum noch, vergleicht die App denselben Teil: den 1. bis 12. dieses Monats mit dem 1. bis 12. des Vormonats. Bei *Alles* gibt es keinen Vergleich, ebenso solange deine Daten den Zeitraum davor nicht ganz abdecken. Darunter stehen der Schnitt je Woche und die Zahl der leer gewordenen Rollen. Die Einzelheiten klappst du nach Themen auf.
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
- Mit **＋ Schritt** ergänzt du einen Schritt nur für diese Bestellung. Beim Tippen schlägt die App übliche Nacharbeit vor, zum Beispiel Schleifen. Hat das Projekt *Arbeitsschritte mit Zeit*, holst du sie mit **Arbeitsschritte übernehmen** auf den Zettel.
- *Versendet oder abgeholt* fragt nach, schließt das Projekt ab und setzt den Druckwunsch auf abgeholt.
- Versanddienst, Sendungsnummer und Datum trägst du selbst ein. Die App fragt bei keinem Dienst nach und schickt dem Kunden nichts.
- **Zettel drucken** liefert eine A4-Seite mit Kästchen und QR-Code. Wer ihn scannt, muss angemeldet sein. Mehrere Zettel druckst du in der Projektliste mit *Auftragszettel drucken*.

### Shop-Bestellungen einlesen (Beta)

Mit nachgebauten Dateien geprüft, nicht mit einem echten Shop. Du verkaufst über Etsy, Shopify oder eBay? Lade dort deine Bestellungen als CSV-Datei herunter. Wähle in Layerholm *Ich verkaufe* und schalte unter *Einstellungen › Funktionen › Projekte* die Funktion *Shop-Bestellungen einlesen* ein. Bei den Projekten findest du dann den Knopf. Nach **Datei wählen** siehst du eine Vorschau. Die App legt erst etwas an, wenn du klickst. Stornierte, erstattete und unbezahlte Bestellungen hakt sie nicht an. Etsy liefert zwei Dateien, die zweite lädst du mit *Zweite Etsy-Datei dazuladen* dazu. Bei anderen Dateien ordnest du die Spalten selbst zu, die App merkt sich das.

<figure class="desk"><img src="../booklets/images/desk-step-shop-orders.jpg" alt="Bildschirmfoto (PC): Shop-Bestellungen: Vorschau vor der Übernahme"><figcaption><span class="chip">PC</span>Shop-Bestellungen: Vorschau vor der Übernahme</figcaption></figure>

Je Bestellung entsteht ein Projekt mit Artikeln, Preis, Kanal und Bestellnummer. Als Preis nimmt die App, was der Käufer gezahlt hat, abzüglich der Steuer, die der Shop einbehält. Beträge in fremder Währung rechnet sie nicht um, du trägst den Eurobetrag ein. Die App druckt nichts, schreibt keine Rechnung und bucht nichts vom Bestand ab.

Name, Anschrift, E-Mail, Telefon und Wunschtexte der Käufer (zum Beispiel eine Gravur) übernimmt Layerholm nur, wenn du den Haken setzt. Dann legt die App die Käufer als Kunden an. Ohne Haken übernimmt sie von ihnen nur das Land. Hat der Käufer einen Wunschtext geschrieben, erinnert dich das Projekt daran, im Shop nachzusehen. Hast du zwei Shops derselben Art, trag beim Einlesen den Namen des Shops ein. Liegt ein Projekt im Papierkorb, sagt die Vorschau das: Stell es dort wieder her, statt die Bestellung neu anzulegen. Die Datei speichert die App nicht. Den letzten Import nimmst du mit einem Klick zurück, geänderte Projekte bleiben.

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

*Mehr › Auswertung › Jahresrückblick*: Drucke, Kilogramm, Druckzeit, Kosten, gekaufte und leer gedruckte Rollen, Filament je Monat, Lieblingsfarben, Materialien, meistgedruckte Modelle, Drucker im Vergleich, längster und schwerster Druck. Der Jahresrückblick beginnt mit demselben Gesamtbild, *Als Bild speichern* legt es auf deinem Gerät ab. Die Strecke rechnet die App je Material, in Metern oder Kilometern.

### Monatsrückblick

*Mehr › Auswertung › Monatsrückblick*: Dein Druckmonat. Mit den Monatsknöpfen oben holst du frühere Monate. Oben steht ein Bild aus Menge, Farben, Drucken, Druckzeit und Strecke, darunter Kacheln, zum Beispiel für Kosten oder Erfolgsquote. Tippe auf eine Kachel, dann siehst du ihr Bild und speicherst es mit *Als Bild speichern* einzeln. Das Bild entsteht auf deinem Gerät und geht nirgendwohin. Das Gesamtbild zeigt weder Beträge noch Namen, das Bild der Kachel *Kosten* zeigt Beträge. Hat dein Strommesser Werte vom eigenen Strom, nennt die Kostenkarte die Kilowattstunden aus deiner Anlage. Das ist an einer echten Solaranlage noch ungeprüft. Abschalten: *Einstellungen › Funktionen › Auswertung › Monatsrückblick*.

<figure class="desk"><img src="../booklets/images/desk-step-month-review.jpg" alt="Bildschirmfoto (PC): Monatsrückblick mit Bild zum Speichern"><figcaption><span class="chip">PC</span>Monatsrückblick mit Bild zum Speichern</figcaption></figure>

### Abzeichen

*Mehr › Auswertung › Abzeichen*: Meilensteine deiner Werkstatt. Dazu gehören dein erster Druck, 10, 100 und 1000 Drucke, 1, 10 und 100 kg Filament, 100 Druckstunden, die erste leere Rolle, die erste Wägung mit der Waage und 30 Tage ohne Fehldruck. Für den letzten zählen mindestens 10 Drucke in dieser Zeit. Die Abzeichen gehören zur Werkstatt und gelten für alle, die sie nutzen. Ein Abzeichen bleibt, auch wenn du alte Drucke löschst. Erreichst du eins, zeigt jedes Gerät einmal einen kurzen Hinweis. Die App rechnet alles aus deinen eigenen Daten und sendet nichts nach außen. Abschalten: *Einstellungen › Funktionen › Auswertung › Abzeichen*.

<!--{/section}-->

<!--{section .kap #k16}-->

<!--{div .keep}-->

## 16. Verkaufen: Kunden, Rechnungen, Mahnungen

<!--{.lead}-->
Nur bei „Ich verkaufe“ (Kapitel 3), im Menü unter *Geld*. Tafel und Kalender gibt es auch ohne Verkaufen.

Beta: Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater.

<!--{/div}-->

Zwei Wege führen zur Rechnung: kurz ohne Projekt oder über ein Projekt. Vorher trägst du einmal deine Rechnungsangaben ein (siehe *Vorab*). Die Bilder zeigen Beispieldaten.

<figure class="desk"><img src="../booklets/images/desk-invoices.jpg" alt="Bildschirmfoto (PC): Rechnungen &amp; Mahnungen" style="max-height:95mm"><figcaption><span class="chip">PC</span>Rechnungen &amp; Mahnungen</figcaption></figure>

### Der kurze Weg: Rechnung ohne Projekt

<!--{div .step}-->

### Ohne Projekt, Schritt 1: Neue Rechnung

Unter *Mehr › Geld › Rechnungen &amp; Mahnungen* tippst du auf **Neue Rechnung**, dann auf **Rechnung ohne Projekt**.

<figure class="desk"><img src="../booklets/images/desk-step-direct-new.jpg" alt="Bildschirmfoto (PC): Der Knopf steht über der Suche"><figcaption><span class="chip">PC</span>Der Knopf steht über der Suche</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Ohne Projekt, Schritt 2: Kunde, wofür, Betrag

Fülle die drei Felder aus und tippe auf **Weiter**. Ohne die Funktion „Kunden“ steht keine Anschrift darauf, dann geht es nur bis 250 €.

<figure class="desk"><img src="../booklets/images/desk-step-direct-window.jpg" alt="Bildschirmfoto (PC): Das kurze Fenster"><figcaption><span class="chip">PC</span>Das kurze Fenster</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Ohne Projekt, Schritt 3: Rechnung stellen

Wähle das **Leistungsdatum** und tippe auf **Rechnung stellen**. Der Eintrag steht auch unter „Projekte“, weiter geht es wie ab *Schritt 4*.

<figure class="desk"><img src="../booklets/images/desk-step-direct-issue.jpg" alt="Bildschirmfoto (PC): Vor dem Ausstellen"><figcaption><span class="chip">PC</span>Vor dem Ausstellen</figcaption></figure>

<!--{/div}-->

<!--{div .together}-->

### Testmodus: erst alles ausprobieren

Spiel alles durch, bevor die erste echte Rechnung rausgeht. Ein Admin schaltet den Test unter <span class="ui">Einstellungen › Rechnungen &amp; Angebote › Testmodus</span> ein.

<figure class="desk"><img src="../booklets/images/desk-test-mode.jpg" alt="Bildschirmfoto (PC): Was im Test gilt und was beim richtigen Start gelöscht wird" style="max-height:95mm"><figcaption><span class="chip">PC</span>Was im Test gilt und was beim richtigen Start gelöscht wird</figcaption></figure>

**Richtig starten** sichert zuerst die Daten und löscht dann alle Testbelege und Testkunden, ohne Papierkorb. Projekte, Drucke, Rollen, deine bisherigen Kunden und Einstellungen bleiben. Sobald es eine echte Rechnung oder Rechnungsnummer gibt, lässt sich der Test nicht mehr einschalten.

<!--{/div}-->

<!--{div .step}-->

### Vorab: Rechnungsangaben eintragen

Trag sie unter *Einstellungen › Rechnungen &amp; Angebote* ein. Ohne die Pflichtangaben stellst du keine Rechnung.

<figure class="desk"><img src="../booklets/images/desk-step-invoice-details.jpg" alt="Bildschirmfoto (PC): Die App prüft die Pflichtangaben"><figcaption><span class="chip">PC</span>Die App prüft die Pflichtangaben</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 1: Kunde anlegen

*Mehr › Geld › Kunden* › neuer Kunde. Die **Kundenart** bestimmt die Mahngebühren.

<figure class="desk"><img src="../booklets/images/desk-step-customer-new.jpg" alt="Bildschirmfoto (PC): Neuer Kunde"><figcaption><span class="chip">PC</span>Neuer Kunde</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 2: Angebot

Trag im Projekt Kunde und **vereinbarten Preis** ein und speichere. Dann **Angebot drucken** oder **Angebot als PDF**; es gilt 30 Tage.

<figure class="desk"><img src="../booklets/images/desk-step-offer-buttons.jpg" alt="Bildschirmfoto (PC): Im Projekt unter „Verkauf“"><figcaption><span class="chip">PC</span>Im Projekt unter „Verkauf“</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 3: Rechnung stellen

Tippe im Projekt auf **Rechnung stellen**, dann auf **Vorschau**: Die App vergibt noch keine Nummer und speichert nichts, **Zurück** führt zu den Eingaben. Bei der Gutschrift geht das auch, die Mahnung kommt als PDF. Nach dem Ausstellen änderst du nur noch über Storno oder Gutschrift.

<figure class="desk"><img src="../booklets/images/desk-step-invoice-preview.jpg" alt="Bildschirmfoto (PC): Vorschau der Rechnung"><figcaption><span class="chip">PC</span>Vorschau der Rechnung</figcaption></figure>

<!--{/div}-->

<!--{div .step .wide}-->

### Schritt 4: Prüfen und verschicken

Die Druckansicht öffnet sich. Später findest du den Beleg unter *Rechnungen &amp; Mahnungen* mit **PDF**, **Drucken** und, mit der Funktion „E-Mail“, **Per E-Mail**.

<figure class="desk"><img src="../booklets/images/desk-step-invoice.jpg" alt="Bildschirmfoto (PC): Die fertige Rechnung"><figcaption><span class="chip">PC</span>Die fertige Rechnung</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 5: Zahlung eintragen

Tippe den Beleg an, fülle Betrag, Datum und Art aus, dann **+ Zahlung eintragen**. Teilzahlungen gehen auch.

<figure class="desk"><img src="../booklets/images/desk-step-payment.jpg" alt="Bildschirmfoto (PC): Beleg mit Zahlung"><figcaption><span class="chip">PC</span>Beleg mit Zahlung</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 6: Mahnen

Der Reiter *Mahnungen* zeigt überfällige Rechnungen mit der nächsten Stufe. Prüfe Gebühr, Frist und Text, dann **Erstellen**.

<figure class="desk"><img src="../booklets/images/desk-step-reminder.jpg" alt="Bildschirmfoto (PC): Zahlungserinnerung"><figcaption><span class="chip">PC</span>Zahlungserinnerung</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 7a: Stornieren

War die ganze Rechnung falsch: Beleg öffnen › **Stornieren** (nur Admin). Danach stellst du die Rechnung neu, schon gezahltes Geld rechnet die App an.

<figure class="desk"><img src="../booklets/images/desk-step-cancel.jpg" alt="Bildschirmfoto (PC): Stornieren"><figcaption><span class="chip">PC</span>Stornieren</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Schritt 7b: Gutschrift

Für einen Teilbetrag: Beleg öffnen › **Gutschrift** (nur Admin). Zahlt der Kunde dann zu viel, steht „Erstattung offen“.

<figure class="desk"><img src="../booklets/images/desk-step-credit.jpg" alt="Bildschirmfoto (PC): Gutschrift"><figcaption><span class="chip">PC</span>Gutschrift</figcaption></figure>

<!--{/div}-->

### Tafel, Kalender und Kunden

Unter *Mehr › Tafel &amp; Kalender* wandern Projekte von Anfrage bis Abgeholt/verschickt. Bei „Nur für mich“ heißen die Spalten Idee, Geplant, In Druck, Fertig und Erledigt. Am Handy tippst du eine Karte an › „Verschieben nach …“.

- **Stand-Link** (ab Werk aus): Der Kunde sieht ohne Anmeldung nur Name, Stand, Termin und Fortschritt. Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr.
- **Angebot per Link annehmen** (ab Werk aus, Unterpunkt vom Stand-Link): Trag im Projekt den vereinbarten Preis ein, speichere und klick auf <span class="ui">Angebot für den Kunden freigeben</span>. Der Kunde sieht über den Stand-Link Positionen, Summe und Gültigkeit und nimmt mit seinem Namen an oder lehnt ab. Die Antwort steht unter „Wartet auf dich“. Änderst du danach Preis oder Positionen, gib das Angebot neu frei. Die App speichert Zeit, Fassung, Betrag, Namen und Nachricht, keine IP-Adresse. Sie druckt, berechnet und bucht nichts von selbst. Von unterwegs geht der Link nur, wenn deine App von außen erreichbar ist.
- **Verkauf an Privatleute:** Für Verträge über das Internet gelten Pflichtangaben und meist ein Widerrufsrecht. Diese Texte liefert die App nicht. Klär das, bevor du die Annahme per Link nutzt.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-step-offer-release.jpg" alt="Bildschirmfoto (PC): Das freigegebene Angebot im Projekt"><figcaption><span class="chip">PC</span>Das freigegebene Angebot im Projekt</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-step-offer-page.jpg" alt="Bildschirmfoto (Handy): Die Seite des Kunden"><figcaption><span class="chip m">Handy</span>Die Seite des Kunden</figcaption></figure>

<!--{/div}-->

<!--{div .pair style="grid-template-columns:140mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-board.jpg" alt="Bildschirmfoto (PC): Tafel" style="max-height:70mm"><figcaption><span class="chip">PC</span>Tafel</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-calendar.jpg" alt="Bildschirmfoto (PC): Kalender mit Lieferterminen" style="max-height:76mm"><figcaption><span class="chip">PC</span>Kalender mit Lieferterminen</figcaption></figure>

<!--{/div}-->

*Mehr › Geld › Kunden* zeigt je Kunde Projekte, Belege, offenen Betrag und Umsatz. *Rechnungen &amp; Mahnungen* listet alle Belege mit Summen, Filtern und „CSV“.

| Knopf in der Kundenkarte (Admin) | Was er tut |
|---|---|
| *Auskunft herunterladen* | Stammdaten, Projekte, Belege, Zahlungen, Mahnungen und verschickte Mails als Datei |
| *Anonymisieren* | Löscht Name und Kontaktdaten, auch in Projekten, Fotobeschriftungen und Notizen. Rechnungen und Mahnungen bleiben unverändert, weil du sie aufbewahren musst. Gilt auch nach dem Zurückspielen einer Sicherung. |

### E-Rechnung und Kunden im Ausland

Das **PDF** ist der Normalfall. Für eine E-Rechnung nimmst du das **ZUGFeRD-PDF** (Firmen) oder die **XRechnung** (XML, Behörden).

Testbelege haben am 25.12.2026 das Prüfprogramm der KoSIT bestanden (XRechnung 3.0.2). Ob das Portal deines Kunden sie annimmt, ist nicht getestet.

Trag bei Kunden im Ausland Land und USt-IdNr. ein. Steuerfrei heißt: Der Preis ist netto, die Rechnung trägt den gesetzlichen Hinweis.

| Kunde | Die App schlägt vor |
|---|---|
| Firma in einem anderen EU-Land mit USt-IdNr. | steuerfreie innergemeinschaftliche Lieferung (beide USt-IdNr. nötig, Zusammenfassende Meldung) |
| Kunde außerhalb der EU | steuerfreie Ausfuhrlieferung (Nachweis nötig) |
| Privatkunde in der EU | normal mit deutscher Umsatzsteuer |

**E-Rechnungspflicht:** Empfangen müssen sie alle Unternehmen seit 2025. Ausstellen an Firmen im Inland: ab 2027 mit mehr als 800.000 € Vorjahresumsatz, ab 2028 alle. Ausgenommen sind Kleinunternehmer, Kleinbeträge bis 250 € und Privatleute. Ein PDF ist keine E-Rechnung. Stand: November 2026, keine Steuerberatung.

**Pflichtangaben** nach § 14 UStG: Name und Anschrift von dir und vom Kunden, Steuernummer oder USt-IdNr., Datum, fortlaufende Nummer, Menge und Art, Leistungsdatum, Netto, Steuersatz und Steuer oder der Hinweis auf § 19 UStG. Bis 250 € brutto dürfen Kunde und Steuernummer fehlen.

### Mahngebühren

| Kundenart | Gebühr |
|---|---|
| Alle, Zahlungserinnerung | immer gebührenfrei |
| Privatperson, Verein | nur tatsächliche Kosten, zusammen höchstens 5 € je Rechnung |
| Firma, Behörde | nur die Pauschale nach § 288 Abs. 5 BGB, einmal je Rechnung, höchstens 40 € |

<!--{.small}-->
Die Grenzen sind vorsichtig gewählt und keine Rechtsberatung. Frag im Zweifel Steuerberatung oder Anwalt.

<!--{div .tip tight}-->
**Aufbewahrung, deine Verantwortung:** Rechnungen und Buchungsbelege bewahrst du in Deutschland in der Regel **8 Jahre** auf, Bücher und Jahresabschlüsse **10 Jahre**, unverändert und lesbar. Die App hilft dabei, ersetzt das aber nicht. Keine Rechtsberatung.
<!--{/div}-->

### Belegarchiv auf dem NAS

Die Funktion „Belegarchiv auf NAS / Freigabe“ (Standard aus) richtet ein Admin unter *Einstellungen › Datensicherung &amp; Export › Aufbewahrung und Belegarchiv* ein. Sie legt jeden Beleg als Datei ab und überschreibt nie eine vorhandene.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Testmodus: Kennzeichen | Nummern beginnen mit `TEST-`, auf PDF und E-Rechnung steht „TEST, keine gültige Rechnung“. |
| Testmodus: Zahlen | Testbeträge stehen nicht in Jahresliste, Monatsbericht, Belegarchiv und Datenauskunft, in der Kundenkarte schon. |
| Testmodus: andere Betriebsart | Die Testdaten bleiben gekennzeichnet, der Test läuft beim Zurückwechseln weiter. |
| Testmodus: Mails | Gehen nur an deine eigene Adresse aus den Rechnungsangaben, Betreff mit „TEST“. |
| Testmodus und ältere Version | Beende den Test vorher, sonst sehen Testrechnungen dort echt aus. Nur der Rückweg unter Linux löscht sie selbst. |
| Vereinbarter Preis fehlt | Das Angebot nimmt das Ergebnis der Kalkulation. |
| 0 % Umsatzsteuer ohne Kleinunternehmer-Haken | Die App erstellt kein Angebot. |
| XRechnung | Braucht deine E-Mail und Telefonnummer und E-Mail und Anschrift des Kunden. |
| Schon bezahlt vor der Rechnung | Darauf steht „Betrag erhalten am …“. |
| Zu viel gezahlt | Die Rückzahlung trägst du beim Storno- oder Gutschrift-Beleg ein. |
| Beleg später | Angaben bleiben wie beim Stellen. Projekte und Kunden mit Belegen lassen sich nicht löschen. |
| Belegnummern | Rechnungen, Stornos und Gutschriften zählen gemeinsam je Jahr ab 001. |
| Falsche Zahlung | **Zurücknehmen** (nur Admin) bucht gegen, gelöscht wird nichts. |
| Doppelklick | Zahlung, Gutschrift oder Mahnung entsteht nur einmal. |
| Mahnstufen | Wartezeit, Gebühr und Frist stellst du ein (Vorgabe 7, 14, 14 Tage, Frist 10 Tage). |
| Storno mit Mahngebühr | Gebühren entfallen, außer du hakst *Mahngebühren (Betrag) einbehalten (Kunde war im Verzug)* an. |
| E-Mail-Adresse eines Kunden | Trägt nur ein Admin ein, damit keine Belege an fremde Adressen gehen. |
| Kundenart, Name, Anschrift | Die Kundenart ändert nur ein Admin, bei Firmen, Vereinen und Behörden auch Name und Anschrift. |
| Verkaufskanäle und Verpackung (ab Werk aus) | Gebühren rechnet die Kalkulation in den Preis ein und zeigt sie als eigene Zeilen. |
| Produktfotos im Angebot (ab Werk aus) | Bis zu 6 Fotos je Projekt. Die App entfernt Ort und Gerät der Aufnahme. |
| Tafel | Projekte, die du auf der Tafel anlegst, stehen darauf. Projekte, die du unter *Projekte* anlegst, fehlen dort ohne „Ich verkaufe“. Der Haken **Auf der Tafel zeigen** entscheidet; abschaltbar unter *Funktionen*. |
| Einnahmen und Ausgaben je Jahr (ab Werk aus) | Unter *Datensicherung &amp; Export*. Zählt nach Zahlungseingang, mit Korrekturzeilen für die USt. Gekaufte Drucker und AMS stehen nicht darin. Nur eine Aufstellung, keine Steuerberatung. |
| Belegarchiv: Fehler | Kommen als Benachrichtigung „Belegarchiv“ und stehen unter *Mehr › Status & Updates*. |
| Belegarchiv: Passwort | Bleibt auf dem Rechner der App. |
| Belegarchiv: Kundendaten | Als CSV; aus Datenschutzgründen bleiben nur die letzten Stände (Vorgabe 8). |
| Nachdruck und E-Rechnung | Zeigen den Stand vom Ausstellen, auch wenn sich Kunde oder Absender später ändern. |
| Testrechnung mahnen | Geht sofort, auch vor der Fälligkeit. |
| Höchstbetrag der Mahngebühr | Privatperson und Verein 5 €, Firma und Behörde 40 € je Rechnung. Der Mahnungs-Dialog zeigt Betrag und Grund. |
| Belegarchiv: Ziel | Die Freigabe der Kopie auf Netzlaufwerk / NAS, eine eigene Freigabe mit Benutzer und Passwort oder ein Ordner. |
| Belegarchiv: Zeitplan | Belege nach jedem neuen Beleg (Vorgabe), täglich, wöchentlich oder per *Jetzt sichern*; Kundendaten täglich oder wöchentlich. |
| Belegarchiv: Datei weicht ab | Die App lässt sie stehen und meldet es (Benachrichtigung „Belegarchiv“). |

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
- **Vorschläge** je Modell, z. B. „Bauplatte reinigen (Spüli, warmes Wasser)“ alle 14 Tage oder 60 Drucke. Hinter dem Intervall steht seine Herkunft: *Richtwert* stammt von der App, prüf ihn im Handbuch deines Druckers. *laut Prusa* stammt aus der Prusa-Anleitung. Für Bambu Lab nennt die App nur Richtwerte.
- **Übernehmen:** Nennt Prusa für eine alte Aufgabe einen anderen Wert, steht er darunter. Deine Aufgabe ändert sich erst, wenn du *Übernehmen* tippst, der Zähler läuft weiter.
- Weitere Vorschläge zählen nach Menge: „Extruder-Zahnräder reinigen“ alle 10 kg und bei Bambu „Filament-Schneidmesser prüfen“ alle 2000 Drucke.
- Aufgaben zu Abfallschacht, Trockenmittel und PTFE-Schläuchen schlägt die App nur für Drucker mit Mehrfarb-Einheit vor (Bambu und Creality K2). Ist ein Drucker noch nicht eingerichtet, rät sie kein Modell.
- **✓ Erledigt** mit optionaler Notiz (z. B. „Schienen gesäubert, neu gefettet“) und **Kosten** (Ersatzteil, Fett). Das Datum liegt heute oder früher. Das Protokoll zeigt, wann was gemacht wurde; die Kosten zählen bei den Kosten je Drucker mit.
- **Druckermeldungen:** Meldet ein Bambu-Drucker etwas Wartungsartiges (schmieren, Düse verstopft, Riemen, Schneidmesser, Filter, Trockenmittel), wird die passende Aufgabe sofort fällig und zeigt den Text des Druckers.
- Fällige Aufgaben kommen als Benachrichtigung aufs Handy.
- **Abrasives Filament** (ab Werk aus, unter *Einstellungen › Funktionen*): Druckst du Carbon, Glasfaser, Leucht- oder Metallfilament, zählt die Düsen-Wartung doppelt und der Verschleiß im Preis 1,5-fach. Beides sind Richtwerte, du änderst sie unter *Einstellungen › Kosten*. Sie gelten nur für neue Drucke.

### Anleitungen, Ersatzteile, Fehlerhilfe

- **Anleitungen zur Wartung:** je Aufgabe ein Link (Hersteller-Wiki, Video). Bei Prusa öffnet *Anleitung von Prusa (englisch)* den Artikel; ohne eigenen Link eine Suche in der Hilfe des Herstellers (Bambu-Wiki, Prusa, Creality, Voron).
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
- **Combo aufteilen:** Unter den Geräten öffnest du **Combo? Preis aufteilen** und trägst ein, was Drucker und AMS einzeln kosten. Die App teilt den Preis der Combo im selben Verhältnis auf. Lässt du den Drucker leer, bekommt er den Rest. Laser und Düsen aus der Packung zählen zum Drucker. Die Abnutzung je Druckstunde rechnet die App nur aus dem Preis des Druckers, sie sinkt beim Aufteilen. Zum Kaufbeleg führen auch die Suche (Combo, Kaufbeleg, AMS Preis) und der Link auf dem leeren Einkaufszettel.
- **Positionen:** Beim Hochladen liest die App den Beleg aus (E-Rechnungen genau, PDF-Text und Fotos als Vorschlag, gelb markiert, bitte prüfen) und bietet die Positionen an. Reichen die festen Regeln nicht und nutzt du eine KI außerhalb des Heimnetzes, geht der Beleg standardmäßig geschwärzt und ohne Foto hinaus (Kapitel 22). Je Gerät wählst du die passende Position; unter den Geräten steht, was zugeordnet ist und was übrig bleibt.
- **Bearbeiten:** Händler, Datum, Beträge und Geräte lassen sich jederzeit ändern, ohne die Datei neu hochzuladen; „Positionen aus der Datei lesen“ liest einen gespeicherten Beleg noch einmal aus.
- Der Betrag des Druckers ist sein Kaufpreis in der Kostenrechnung, der Betrag eines AMS steht bei *Auswertung › Kosten je Drucker* beim zugehörigen Drucker. Belege eintragen dürfen nur Admins; „Nur ansehen“ sieht nur die Garantie.

<!--{/section}-->

<!--{section .kap #k18}-->

<!--{div .keep}-->

## 18. Etiketten, QR-Deckel, Fachschilder und NFC

<!--{.lead}-->
Rollen und Fächer bekommen Codes zum Selberdrucken (<span class="ui">Lager › Werkzeuge ▾ › QR-Codes</span>). Ein Scan öffnet Rolle oder Fach.

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-qr-codes.jpg" alt="Bildschirmfoto (PC): QR-Codes drucken: Rollen-Deckel"><figcaption><span class="chip">PC</span>QR-Codes drucken: Rollen-Deckel</figcaption></figure>

<figure class="mob tall"><img src="../booklets/images/mob-qr-shelf.jpg" alt="Bildschirmfoto (Handy): Fächer: Regal-Klemme fürs Filament-Regal wählen"><figcaption><span class="chip m">Handy</span>Fächer: Regal-Klemme fürs Filament-Regal wählen</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{div .tip tight}-->
**Drucken:** Code-Seite aufs Bett, Filament 1 Weiß, 2 Schwarz. *„Mit Aussparung für NFC-Aufkleber“* gibt Platz für einen 25-mm-Aufkleber.
<!--{/div}-->

### Bambu-Rollen am Chip, andere Chips, Waage

Bambu-Chips verknüpft die App selbst, sobald die Rolle im richtigen Fach steckt; sonst tippst du auf *Zuordnen*. **OpenPrintTag** liest das Handy (Beschreiben experimentell), **TigerTag** nur ein Leser wie ein ESP32. Die **Waage** (ab Werk aus) schickt Gewicht und Chip-Nummer.

### Etiketten, QR-Deckel & Farbmuster

- **Deckel drucken:** Anzahl wählen. Die NFC-Mulde geht ab 32 mm Nabenloch.
- **Gedruckte verwalten …** löscht Fehldrucke und zeigt vorher, was verloren geht.
- **Papier-Etiketten:** Format und Aufbau wählen, **Etiketten öffnen**, mit 100 % und ohne Ränder drucken. Ein langer Name läuft in eine weitere Zeile, solange auf dem Etikett Platz ist. **Als Bild speichern** bleibt auf deinem Gerät.
- **Farbmuster** (*Mehr › Sorten &amp; Farben*): ein Plättchen je Farbe, auf Wunsch mit NFC-Mulde zur Sortenseite.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Deckel auf neuer Rolle | Der NFC-Link gehört zum Deckel und bleibt gültig. |
| Höchste Deckelnummern gelöscht | Die nächste Druckplatte vergibt sie wieder, Nummern mitten drin bleiben gesperrt. |
| Heiß getrocknete Rolle mit normalem Deckel | Die App fragt nach. |
| Unbekannte Bambu-Rollen | Von selbst anlegen: Haken unter *Einstellungen › Drucker &amp; AMS*. |
| Aufkleber fürs iPhone | Nicht sperren. |
| Druck aller Codes | 3MF zweifarbig, Code-Seite aufs Bett, bis 16 Deckel je Platte. |
| NFC-Mulde | 0,5 mm tief, für Aufkleber Ø 25 mm. Fach-Clips werden damit 30 mm breit. |
| QR-Deckel | Nabenloch Ø 55 (Standard), 63, 52, 32 oder eigenes Maß. |
| Flaches Schild (K-1) | 30 mm breit; Magnete Ø 6–12 mm. |
| Farbmuster | Plättchen 50 × 26 mm, mit NFC 78 mm breit (Mulde 26 × 26 × 0,6 mm, NTAG215). |
| Regal-Klemme drucken | Ohne Stützen, Schild nach unten, zweifarbig. Für zwei Streben eignet sich PETG, weil es nachgibt. |
| Testdruck Klemme und Stange | A eng (Standard), B mittel, C locker, an 1, 2 oder 3 Punkten. Echte Klemmen druckt die App in A, bei Stangen wählst du die Passung. |
| Stangen-Clip | Durchmesser 4–40 mm (Vorgabe 12) mit dem Messschieber messen. |
| Klemm-Clip | Kante 0,8–25 mm dick, Backentiefe einstellbar. |
| Eigener Clip | Ebene Fläche von etwa 17 × 17 mm (nur Code) oder 25 × 25 mm (mit Fachnummer). |
| Papier-Etiketten | 62 × 29, 54 × 17, 50 × 30, 40 × 30 mm oder A4-Bogen. |
| Scannen ohne HTTPS | Nur per Foto (⌖), ein Live-Bild braucht HTTPS. |
| Nach dem Scan | Rolle: Wiegen, Anbrechen, Verbraucht, Bearbeiten. Freier Deckel: fragt nach der Rolle. Fach: zeigt das Lager dazu, bei der Inventur erst Fach, dann Rollen. |

<!--{/section}-->

<!--{section .kap #k18b}-->

<!--{div .keep style="break-before:page"}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### So sehen sie aus

<!--{style="max-width:170mm"}-->
Links die Vorschau, rechts die Rückseite mit der Mulde für den NFC-Aufkleber (NTAG213/215).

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
      <b>QR-Deckel</b><span>Steckt bündig im Nabenloch (Standard Ø 55 mm, andere Maße wählbar) und wandert mit seiner Nummer auf die nächste Rolle. Für heiß getrocknete Rollen den Haken <i>Hitzefest</i> setzen und in ASA oder PC drucken.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-rack.svg" alt="Regal-Klemme Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="104" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <rect x="30" y="86" width="22" height="14" rx="2" fill="var(--sk2)" stroke="var(--sk3)" stroke-width=".8"/><text x="41" y="110" text-anchor="middle" font-size="6.5" fill="var(--muted)">Klemme</text>
  <circle cx="64" cy="52" r="19" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="64" y="50" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="64" y="60" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Regal-Klemme (1-01)</b><span>Für das „Filament Rack System“ (unten), rastet auf der Strebe ein.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-panda.svg" alt="Panda-Clip Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="112" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <rect x="27" y="12" width="56" height="12" rx="2" fill="var(--sk2)" stroke="var(--sk3)" stroke-width=".8"/><text x="55" y="21" text-anchor="middle" font-size="6.5" fill="var(--muted)">Klemm-Backen</text>
  <circle cx="55" cy="62" r="24" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="55" y="60" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="55" y="70" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Panda Station (P-1)</b><span>Von vorne auf den Griff vor dem Fach schieben.</span></div>

<div class="tagcard"><div class="tagimgs"><img src="../booklets/images/shelf-kallax.svg" alt="Kallax-Schild Vorderseite"><svg viewBox="0 0 110 140" class="sk" role="img" aria-label="Rückseite Fachschild mit NFC-Mulde">
  <rect x="25" y="10" width="60" height="104" rx="3" fill="var(--sk1)" stroke="var(--sk3)" stroke-width="1"/>
  <circle cx="55" cy="52" r="24" fill="#fff" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3"/>
  <text x="55" y="50" text-anchor="middle" font-size="8" font-weight="700" fill="var(--accent-d)">NFC</text>
  <text x="55" y="60" text-anchor="middle" font-size="6.5" fill="var(--accent-d)">Ø 25 mm</text>
</svg></div>
      <b>Flach (K-1)</b><span>Für jedes Regal: kleben, schrauben oder mit Magneten. Magnete und NFC zusammen gehen nicht.</span></div>

<!--{/div}-->

<!--{/div}-->

<!--{div .cols style="margin-top:4mm"}-->

<!--{div}-->

### Fächer einem Lagerort zuordnen

Unter <span class="ui">Einstellungen › Lager › Lagerorte › ✎</span> ordnest du jedem Lagerort seine Schilder zu. Scannen (⌖) filtert das Lager auf das Fach.

**Viele Fächer:** Im Reiter „Fächer“ Reihen und Fächer angeben; die App legt die Unterorte an.

**RFID zuordnen** (Funktion „NFC-Aufkleber“, Handy mit NFC). Nicht mit einem echten NFC-Handy geprüft.

<!--{/div}-->

<!--{div}-->

### NFC statt QR

- Auf den Aufkleber kommt derselbe Link wie im QR-Code: <span class="ui">Mehr › Etiketten, QR-Deckel &amp; NFC › NFC-Aufkleber</span>.
- **Android** schreibt ihn direkt (Chrome, HTTPS), **iPhone** mit der App „NFC Tools“. Die Links gehen nur im Heimnetz.
- Fremde Chips ordnest du einmal einer Rolle zu. Die Zuordnung löschst du unter *Zugeordnete Chips*.
- Normale Aufkleber vertragen kein Trocknen über ~70 °C.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k18c}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### Am Filament-Regal: so sitzt die Klemme

<!--{style="max-width:170mm"}-->
Die Klemmen passen zum **„Filament Rack System – Spool &amp; Filament Holder“** auf MakerWorld:

<!--{.link}-->
[makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841](https://makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841)

<!--{/div}-->

<!--{div .cols}-->

<!--{div}-->

### Anbringen

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Unter <span class="ui">QR-Codes › Fächer › Filament-Regal</span> Klemme für 1 oder 2 Streben wählen, Nummern eintragen, ohne Stützen drucken.
1. Von vorne über die Strebe schieben, bis sie einrastet.

<!--{div .tip tight}-->
**Erst den Testdruck ohne QR-Code:** drei Größen A, B, C. Die echten Klemmen druckt die App in A.
<!--{/div}-->

Seite (links oder rechts) und Lage (innen bündig oder mittig) wählst du dazu, die Vorschau zeigt beides.

<!--{/div}-->

<!--{div}-->

### Nummern und Lagerorte

Bewährt hat sich **Ebene-Fach**: 1-01 = erste Ebene, erstes Fach.

<!--{div .tip tight}-->
**Andere Regale:** **Klemm-Clip** (C-1) für jede Kante oder **Eigener Clip** (E-1) mit deinem Modell; die nötige Fläche nennt die App.
<!--{/div}-->

<!--{div .tip style="margin-bottom:0" tight}-->
**Runde Stangen** (S-1): Durchmesser messen, Passung mit dem Testdruck wählen. **Noch nicht an einem echten Regal erprobt.**
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k19}-->

<!--{div .keep}-->

## 19. Strom und Kosten

<!--{.lead}-->
Die Druckkosten bestehen aus Filament, Strom, Verschleiß, Verbrauchsmaterial und Kleinteilen, auf Wunsch mit Fehldruck-Aufschlag. Messende Steckdosen liefern echte Werte, die anderen kann die App schalten.

<!--{div .pair style="grid-template-columns:96mm 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-set-power.jpg" alt="Bildschirmfoto (PC): Einstellungen › Strom &amp; Steckdosen" style="max-height:128mm"><figcaption><span class="chip">PC</span>Einstellungen › Strom &amp; Steckdosen</figcaption></figure>

<!--{div}-->

<!--{style="margin-top:0"}-->
### Welche Steckdosen gehen?

- **Shelly** (Plug S, Plus, Pro, Leisten; Gen2 oder neuer).
- **Tasmota** (z. B. Nous A1T, Athom).
- **FRITZ!DECT 200/210** an der FRITZ!Box.
- **Home Assistant**: jede Steckdose, die HA kennt (Zigbee, Tapo/Kasa, Eve, myStrom …), egal von welchem Hersteller.

⚠ Tasmota, FRITZ!DECT und Home Assistant als Steckdose: Nicht an echtem Gerät geprüft.

- Den Zugangsschlüssel für Home Assistant erzeugst du dort unter *Profil › Sicherheit*, *Aus Home Assistant wählen* listet die Sensoren.
- **↻ Dosen abfragen** holt die Werte.
- Bekommt eine Shelly-Leiste eine neue IP, sucht die App sie im Heimnetz und meldet das. Eine feste IP ist besser.

<!--{/div}-->

<!--{/div}-->

- Verlangt eine Shelly ein Passwort, schalte die Anmeldung am Gerät aus oder binde sie über Home Assistant ein.
- Alte Stromdaten aus der Shelly Cloud holst du einmalig unter *Strom &amp; Steckdosen* nach: erst *Testen*, dann *Importieren*. Server und Schlüssel stehen in der Shelly-App unter *Benutzereinstellungen › Cloud-Autorisierungsschlüssel*. Die App übernimmt nur Werte aus der Zeit vor ihrer eigenen Messung.

Shelly, Tasmota und Home Assistant gehen auch ohne Strommessung. Statt Watt steht dann „misst nicht“.

Je Dose wählst du, was dran hängt: Drucker, AMS, Filamenttrockner (mit dieser Funktion) oder ein anderes Gerät. Wie du die Dosen einträgst: Heft „Installation und Einrichtung“, Kapitel 16.

<!--{div .tip style="margin-bottom:0" tight}-->
**AMS-Dose unbekannt?** Trockne nur eine Einheit: Nach 1–2 Minuten erkennt die App ihre Dose. Ladegeräte und freie Dosen stellst du auf „Anderes Gerät“.
<!--{/div}-->

<!--{/div}-->

<!--{div .step}-->

### Strompreis nach Zeit

Ab Werk gilt ein Preis. Unter *Einstellungen › Preise für die Berechnung* wählst du *Nach Uhrzeit* oder *Aus Home Assistant*.

- Ein Zeitfenster darf über Mitternacht gehen und gehört zu dem Tag, an dem es beginnt. Außerhalb der Zeitfenster gilt der Strompreis.
- Der Sensor misst in €/kWh oder ct/kWh. Antwortet er länger als zwei Stunden nicht, rechnet die App mit dem Strompreis. ⚠ Nicht mit einem echten Preis-Sensor geprüft.
- *Schnell rechnen* und Angebot nehmen den festen Strompreis, gebuchte Drucke ändern sich nicht.

<figure class="desk"><img src="../booklets/images/desk-step-power-price.jpg" alt="Bildschirmfoto (PC): Preise für die Berechnung mit Strompreis"><figcaption><span class="chip">PC</span>Preise für die Berechnung mit Strompreis</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Was du davon hast: die Seite Strom

<span class="ui">Mehr › Auswertung › Strom</span> zeigt je Dose den Zählerstand seit dem Anschließen und die aktuellen Watt, dazu den Verbrauch je Tag (7, 30 oder 90 Tage) und je Monat, getrennt nach Drucken, Leerlauf und Trocknen. Der Verlauf beginnt mit dem Einrichten.

<figure class="desk"><img src="../booklets/images/desk-step-power-page.jpg" alt="Bildschirmfoto (PC): Die Seite Strom mit Beispielwerten"><figcaption><span class="chip">PC</span>Die Seite Strom mit Beispielwerten</figcaption></figure>

<!--{/div}-->

- **Je Druck:** Läuft die Messung von Anfang an, rechnet die App mit den gemessenen kWh.
- **Beim Trocknen** nennt die Meldung Dauer und kWh.
- **Dose ohne Messung:** Die App schaltet sie beim Leerlauf, per Telegram, Notfall-Knopf, Rauchmelder und Trockner und zeigt „misst nicht“. Watt, Verlauf, Strom je Druck und Trocknen und das Erkennen der AMS-Dose fehlen.
- **Ohne Steckdosen oder ohne Messung:** Strom = Druckzeit × Watt-Angabe des Druckers × Strompreis (Kosten je Projekt und Drucker: Kapitel 15). Verschleiß = Anschaffungspreis ÷ Lebensdauer in Stunden (je Drucker einstellbar).

<!--{div .step}-->

### Leerlauf: Drucker an, aber kein Druck

Unter <span class="ui">Einstellungen › Strom &amp; Steckdosen › Leerlauf</span> wählst du: ein Hinweis nach 30 min mit Knopf „Drucker ausschalten“, oder automatisch aus nach 60 min.

- Nie, solange der Drucker druckt, ein AMS trocknet oder ein Heizer heiß ist (Düse, Bett oder ein anderer Heizer über 50 °C). Das AMS trocknet mit dem Strom des Druckers, deshalb bleibt dieser dabei an.
- In der Telegram-Meldung stehen die Knöpfe *ausschalten* und *wieder einschalten*.
- ⚠ Automatisches Ausschalten nach Leerlauf: Nicht an echtem Gerät geprüft.

<figure class="desk"><img src="../booklets/images/desk-step-power-idle.jpg" alt="Bildschirmfoto (PC): Die Zeiten für den Leerlauf"><figcaption><span class="chip">PC</span>Die Zeiten für den Leerlauf</figcaption></figure>

<!--{/div}-->

- **Wer schalten kann:** Shelly, Tasmota, FRITZ!DECT und Home Assistant (mit Schalter). Von selbst schaltet die App nur aus, wenn der Drucker gerade seinen Zustand und alle Temperaturen meldet. PrusaLink-Drucker und Drucker ohne Druckbett schaltet sie deshalb nie von selbst ab.
- Lässt sich die Dose nicht schalten, versucht es die App alle 5 Minuten wieder und meldet es beim zweiten Fehlschlag.
- Trag die Adresse von Home Assistant ohne Benutzer und Passwort ein. Sie muss direkt antworten, Weiterleitungen folgt die App nicht.
- **Tasmota mit mehreren Relais:** Jedes Relais steht einzeln zur Wahl. Wählst du keines, schaltet die App Relais 1. Hat das Gerät nur einen Zähler, misst die App nur bei Relais 1.
- **Dose aus Home Assistant statt IP-Adresse:** *Aus Home Assistant wählen*, anhaken, *Übernehmen*, *Speichern*, Drucker zuordnen. Schalten ohne Messung lief bisher nur mit nachgebauten Steckdosen.
- Weiß die App nach einem Update nicht sicher, zu welchem Drucker eine Dose gehört, schaltet sie nicht (außer bei Notfall-Knopf und Rauchmelder) und fragt nach.

<!--{div .step}-->

### PV-Anlage

Mit Home Assistant liest die App den Netzbezug. Kommt der Strom gerade vom Dach, zählt nur die entgangene Einspeisevergütung.

1. Schalte unter <span class="ui">Einstellungen › Funktionen</span> die *PV-Anlage* ein.
1. Setz unter <span class="ui">Einstellungen › PV-Anlage</span> den Haken *Ich habe eine PV-Anlage*.
1. Trag Einspeisevergütung in €/kWh, Adresse von Home Assistant, langlebigen Zugangsschlüssel (in HA unter *Profil › Sicherheit › Token erstellen*) und den Sensor für den Netzbezug in Watt ein, zum Beispiel `sensor.netzbezug`. Als Add-on lässt du Adresse und Schlüssel leer.
1. Tippe auf **Testen**. Der Sensor muss positiv sein, solange Strom aus dem Netz kommt. Ist er dann negativ, setz *Vorzeichen umdrehen*.

<figure class="desk"><img src="../booklets/images/desk-step-pv.jpg" alt="Bildschirmfoto (PC): Die Einstellungen der PV-Anlage"><figcaption><span class="chip">PC</span>Die Einstellungen der PV-Anlage</figcaption></figure>

<!--{/div}-->

Zieht das Haus 100 W aus dem Netz, während Drucker und AMS 300 W brauchen, rechnet die App ein Drittel zum Netzpreis. Ohne Messwert rechnet sie alles zum Netzpreis, frühere Drucke bleiben.

<!--{/section}-->

<!--{section .kap #k20}-->

<!--{div .keep}-->

## 20. Mehr: alle weiteren Seiten

<!--{.lead}-->
Oben auf *Mehr* stehen vier feste Knöpfe: Einstellungen, Status & Updates, Hilfe und Problem melden. Darunter liegen Zeilen in Gruppen, am PC in Spalten; jede öffnet eine Seite mit Reitern oben. Abgeschaltete Funktionen tauchen nicht auf. Ist ein Reiter unten ausgeschaltet (z. B. Einkauf), erscheint seine Seite hier als Zeile. Ein Suchfeld findet alle Seiten, auch unter ihren alten Namen. Am PC stehen dieselben Ziele im Menü links (Bild in Kapitel 1). Bereiche, die du aus deiner Leiste genommen hast, stehen oben unter <i>Nicht in der Leiste</i>; ganz unten unter <i>Konto</i> meldest du dich ab.

<!--{/div}-->

<figure class="desk"><img src="../booklets/images/desk-step-more.jpg" alt="Bildschirmfoto (PC): Die Seite „Mehr“ mit Suchfeld, vier Knöpfen und Zeilen in Gruppen" style="max-height:105mm"><figcaption><span class="chip">PC</span>Die Seite „Mehr“ mit Suchfeld, vier Knöpfen und Zeilen in Gruppen</figcaption></figure>

<table class="t">
    <tr><th style="width:42mm">Ziel</th><th>Kurz erklärt</th></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Oben, immer da</b></td></tr>
    <tr><td>Einstellungen</td><td>Kapitel 21.</td></tr>
    <tr><td>Status &amp; Updates</td><td>Laufen alle Dienste, Speicher je Laufwerk, Virenscanner und Updates. Mit Admin-Recht auch der Reiter <i>Protokoll</i> mit Fehlern und Änderungen.</td></tr>
    <tr><td>Hilfe</td><td>Suche, häufige Fragen und <i>Tour starten</i>.</td></tr>
    <tr><td>Problem melden</td><td>Fertiger Text für eine Meldung (Kapitel 21).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Heute</b></td></tr>
    <tr><td>Wartet auf dich</td><td>Alles, was gerade etwas von dir braucht (Kapitel 1).</td></tr>
    <tr><td>Startübersicht</td><td>Dashboard mit wählbaren Kacheln (Kapitel 1).</td></tr>
    <tr style="break-after:avoid"><td colspan="2"><b>Drucken</b></td></tr>
    <tr><td>Druckwünsche, Gäste</td><td>Zwei Ziele: Wünsche bearbeiten; Gäste einladen und verwalten (Kapitel 14). <i>Gäste</i> sieht nur ein Admin.</td></tr>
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

<!--{div .step}-->

### Daten übernehmen

<span class="ui">Mehr › Selten gebraucht › Daten übernehmen</span>: Woher kommst du? **Spoolman**, **Excel- oder Google-Tabelle**, **Bambu Handy / Bambu-Cloud**, **Zettel, Kopf oder gar nichts** oder **Andere App (CSV-Export)**.

Danach zeigt der Assistent die passenden Schritte zum Abhaken. Schritte, die in der App stattfinden, haben einen *Öffnen*-Knopf zur richtigen Seite.

<figure class="desk"><img src="../booklets/images/desk-step-switchover.jpg" alt="Bildschirmfoto (PC): Die Auswahl, woher du kommst"><figcaption><span class="chip">PC</span>Die Auswahl, woher du kommst</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Status & Updates

Hier siehst du, ob alle Dienste laufen, wie viel Speicher je Laufwerk frei ist und ob es eine neue Version gibt.

<figure class="desk"><img src="../booklets/images/desk-step-status.jpg" alt="Bildschirmfoto (PC): Updates, Speicherplatz und Programm"><figcaption><span class="chip">PC</span>Updates, Speicherplatz und Programm</figcaption></figure>

<!--{/div}-->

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
Die Einstellungen sind in Gruppen sortiert, *Einstellung suchen* findet einen Eintrag direkt. Nur Admins sehen alle. Am PC stehen die Gruppen in zwei Spalten. Immer ist nur eine Gruppe offen, halb Getipptes bleibt stehen.

<!--{div .pair .short}-->

<figure class="desk"><img src="../booklets/images/desk-set-printer.jpg" alt="Bildschirmfoto (PC): Drucker &amp; AMS: je Drucker eine Karte"><figcaption><span class="chip">PC</span>Drucker &amp; AMS: je Drucker eine Karte</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-set-printer.jpg" alt="Bildschirmfoto (Handy): Drucker einrichten"><figcaption><span class="chip m">Handy</span>Drucker einrichten</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

Drucker verbinden: Heft „Installation und Einrichtung“, Kapitel 7.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-set-account.jpg" alt="Bildschirmfoto (PC): Konto &amp; Benutzer" style="max-height:80mm"><figcaption><span class="chip">PC</span>Konto &amp; Benutzer</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-set-features.jpg" alt="Bildschirmfoto (PC): Funktionen an- und abschalten" style="max-height:80mm"><figcaption><span class="chip">PC</span>Funktionen an- und abschalten</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Einstellung suchen

Tipp ein Stichwort ein, die App öffnet die passende Stelle.

<figure class="desk"><img src="../booklets/images/desk-step-settings-search.jpg" alt="Bildschirmfoto (PC): Treffer für „Strompreis“"><figcaption><span class="chip">PC</span>Treffer für „Strompreis“</figcaption></figure>

<!--{/div}-->

<table class="t">
    <tr><th style="width:40mm">Gruppe</th><th>Inhalt</th></tr>
    <tr><td>Konto &amp; Benutzer</td><td>Passwort, Zwei-Faktor-Anmeldung, Benutzer und Rollen, Startseite, Zugriff von außen, HTTPS (Windows).</td></tr>
    <tr><td>Darstellung</td><td>Leiste unten, Ansicht je Gerät, Hell/Dunkel, Stil, Farben, Drucker-Grafiken.</td></tr>
    <tr><td>Drucken für andere</td><td>Betriebsart (Kapitel 3), Name der Werkstatt, Datenschutz-Kontakt, Gäste als Kunden (Kapitel 14).</td></tr>
    <tr><td>Funktionen</td><td>Alle Bereiche ein- und ausschalten, mit Suche. Was du ausschaltest, behält seine Daten.</td></tr>
    <tr><td>Drucker &amp; Mehrfarb-Einheiten</td><td>Je Drucker Verbindung, Modell, Kosten, Kamera, AMS und Hotends; dazu Zeitraffer, Ruhezeiten, Statuslicht.</td></tr>
    <tr><td>Strom &amp; Steckdosen</td><td>Strompreis, Steckdosen, Leerlauf, Melder (Kapitel 7 und 19).</td></tr>
    <tr><td>PV-Anlage</td><td>Einspeisevergütung und Netzbezug aus Home Assistant.</td></tr>
    <tr><td>Waage</td><td>Schlüssel, Wiege-Optionen und letzte Messungen.</td></tr>
    <tr><td>Waage selbst bauen</td><td>Bauanleitung und Downloads (Kapitel 26).</td></tr>
    <tr><td>Lager</td><td>Lagerorte, Codes, Leerspulen, Profile, eigene Felder, Etikettendrucker (ab Werk aus; nicht an echtem Gerät geprüft).</td></tr>
    <tr><td>Einkauf &amp; Bestellwesen</td><td>Preisprüfung, Versandkosten, Lieferzeiten, Bestellmails.</td></tr>
    <tr><td>Preise für die Berechnung</td><td>Strompreis, Verbrauchsmaterial, Fehldruck-Aufschlag, Trocknen, Marge und MwSt.</td></tr>
    <tr><td>Auftragszettel</td><td>Schritte für neue Zettel (Kapitel 15).</td></tr>
    <tr><td>Rechnungen &amp; Angebote</td><td>Rechnungsangaben, Steuersätze, Textbausteine, Testmodus (Kapitel 16).</td></tr>
    <tr><td>Benachrichtigungen &amp; E-Mail</td><td>Weg, Meldungsarten, Ruhezeit, Mailserver (Kapitel 23).</td></tr>
    <tr><td>Home Assistant</td><td>Sensoren und Statuskarte.</td></tr>
    <tr><td>Spoolman-Schnittstelle</td><td>Andere Programme lesen Rollen und melden Verbrauch.</td></tr>
    <tr><td>KI</td><td>Keine, eigener Server, Claude oder OpenAI-kompatibel (Kapitel 22).</td></tr>
    <tr><td>Datensicherung &amp; Export</td><td>Sicherung, Import, Export, Beispieldaten, Zurücksetzen (Kapitel 24), API-Schlüssel und Webhooks.</td></tr>
    <tr><td>Zeitzone</td><td>Zone für Tage, Uhrzeiten und Zeitpläne.</td></tr>
    <tr><td>Speicherplatz</td><td>Belegung und Aufräumen (Kapitel 24).</td></tr>
    <tr><td>Modell-Bibliothek</td><td>Ablageort der Modelle.</td></tr>
  </table>

<!--{div .step}-->

### Funktionen in Bereichen mit Suche

Unter *Einstellungen › Funktionen* filtert „Funktion suchen …“ die Schalter. Kleinere Schalter stehen eingeklappt unter ihrem Hauptschalter: Tippe auf die Zeile **Unterpunkte**. Die Suche findet sie auch.

<figure class="desk"><img src="../booklets/images/desk-step-subpoints.jpg" alt="Bildschirmfoto (PC): Funktion mit offenen „Unterpunkten“"><figcaption><span class="chip">PC</span>Funktion mit offenen „Unterpunkten“</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-step-feature-search.jpg" alt="Bildschirmfoto (PC): Suche nach „Drucker“ in den Funktionen"><figcaption><span class="chip">PC</span>Suche nach „Drucker“ in den Funktionen</figcaption></figure>

<!--{/div}-->

### Update-Prüfung und Fehler melden

- **Update-Prüfung** (ab Werk an): Layerholm fragt zweimal am Tag bei GitHub nach. GitHub sieht deine Internet-Adresse, deine Daten schickt die App nicht mit. Abschalten unter *Mehr › Status & Updates* oder *Funktionen*.

- **Updates auf Klick** (Linux, Proxmox, Windows; ab Werk aus): Dafür brauchst du den **Update-Helfer** und den Schalter *Funktionen › Updates auf Klick einspielen*.
  1. Linux und Proxmox: Installation einmal mit `WITH_UPDATE_HELPER=1` ausführen.
  1. Windows: `Layerholm-Setup.exe` starten und „Update-Helfer einrichten“ anhaken.
  
  Während eines Drucks startet kein Update. Die App sichert vorher die Datenbank, der Helfer prüft die Signatur. Startet die neue Version nicht, läuft wieder die alte. Nach einem Stromausfall: Linux `bash layerholm/install.sh --rollback`, Windows Setup noch einmal starten.
  - **Geprüft** in einem Proxmox-Container und einer Windows-11-VM, nicht auf einem Raspberry Pi. Die Anleitungen im Update-Fenster sind noch nicht auf echten Installationen geprüft.
  - Das Windows-Setup hat kein gekauftes Zertifikat, Windows kann es sperren. Schalte die Sperre nicht aus. An einem echten Rechner nicht geprüft.
  - Nur Admins starten es. Der Helfer läuft mit allen Rechten (`SECURITY.md`). Entfernen: `install.sh --remove-update-helper`, unter Windows im Setup den Haken wegnehmen.
  

<figure class="desk"><img src="../booklets/images/desk-update.jpg" alt="Bildschirmfoto (PC): Das Fenster „Update verfügbar“ mit erfundener Beispielversion"><figcaption><span class="chip">PC</span>Das Fenster „Update verfügbar“ mit erfundener Beispielversion</figcaption></figure>

- **Problem melden:** Käfer-Knopf oben auf jeder Seite. Die App baut einen Text ohne Adressen, Namen, Seriennummern und Schlüssel und sendet selbst nichts. Du schickst ihn über GitHub (**öffentlich**) oder an layerholm@gmail.com (der Entwickler sieht deine Adresse, beim Lesen hilft die KI Claude von Anthropic). Lies ihn vorher.

### HTTPS unter Windows

Unter Windows ohne Docker schaltest du HTTPS mit eigenem Zertifikat unter *Konto & Benutzer › HTTPS* ein (ab Werk aus).

### Gast-Zugang (optional)

- Ein eigenes Gäste-Programm neben der App (Funktion „Gast-Zugang“, ab Werk aus). Einrichten und verwalten: Kapitel 14.
- Vor dem Ausschalten: **Gast-Zugang sperren** auf der Seite *Gäste*, sonst nimmt das Programm weiter Wünsche an.
- **Geprüft:** Windows 11 (Neuinstallation, Anmeldung, Update, Rückweg), Debian 12 (Update, Rückweg). Aus dem Internet beim Autor hinter Caddy mit echten Gästen.
- **Ungeprüft:** Fotos und Dateien von echten Gästen, ARM und NAS. Lade zuerst nur Testgäste ein.

Ist er länger als 10 Minuten weg, kommt eine Meldung. **Docker und Add-on:** Jeder Gast zählt als von außen und braucht HTTPS und den Zugang von außen. Im Add-on trägst du den Proxy bei `guest_proxy` ein, nur Netze in `GATEWAY_INNER_NETWORKS` zählen als innen.

<h4>Schlüssel des Gast-Zugangs erneuern</h4>

Nötig, wenn der Schlüssel zwischen App und Gast-Zugang in falsche Hände geraten ist. Unter Linux als root:

1. Gast-Zugang und App anhalten: `systemctl stop layerholm-gateway layerholm`
1. Den alten Schlüssel löschen: `rm /var/lib/layerholm-gateway/sync-key.json`
1. Einen neuen erzeugen: `runuser -u layerholm-gateway -- env GATEWAY_DATA_DIR=/var/lib/layerholm-gateway node /opt/layerholm/gateway/server.js --create-key`
1. Ihn für die App kopieren: `install -m 600 -o layerholm -g layerholm /var/lib/layerholm-gateway/sync-key.json /var/lib/layerholm/gateway-key.json`
1. Beide starten: `systemctl start layerholm-gateway layerholm`

<!--{.small}-->
Docker und Add-on: `sync-key.json` im Ordner `gateway` des Datenordners (früher `pforte`) löschen und den Container neu starten.

<h4>Gast-Zugang neu aufbauen</h4>

Nach Zurückspielen, Umzug oder Neuaufsetzen: *Mehr › Gäste › Fristen und Löschungen › Gast-Zugang neu aufbauen*. Modell-Dateien, Fotos und Antworten der Materialberatung fehlen danach beim Gast, in der App bleiben sie.

Nach dem Zurückspielen gelten dort die Passwörter von damals. Kennt jemand ein altes, sperre den Gast oder setze seinen Zugang zurück.

<!--{.small}-->
Datenschutz: Trage Name und Kontakt der Werkstatt unter *Drucken für andere* ein. Daten und Fristen: `docs/legal/PROCESSING-RECORD.md`.

<h4>Fotos der Gäste</h4>

Funktion *Gast-Zugang: Fotos der Gäste* (ab Werk aus). Sie braucht einen Virenscanner (`GATEWAY_CLAMD`, Anleitung `OPERATION.md`).

Ohne Virenprüfung gibt es Fotos nur, wenn du bewusst `GATEWAY_IMAGE_SCAN=0` setzt. Der Gast-Zugang entfernt Standort, Aufnahmezeit und Kameradaten. Die Fotos gehören zu den Daten des Gasts und werden mit ihm gelöscht.

<!--{.small}-->
Ein Gesicht oder eine Hausnummer im Bild bleibt, wie es ist.

### Statuskarte für Home Assistant

*Einstellungen › Home Assistant* › **Statuskarte für HA** liefert den Text für eine Dashboard-Karte.

**Sensoren:** Funktion *Home Assistant* einschalten, dann *Über MQTT* (empfohlen) oder *Direkt* wählen.

**Spoolman-Schnittstelle:** einschalten und im anderen Programm die Adresse der App eintragen. **Achtung:** Sie hat keine Anmeldung; nur Geräte im Heimnetz erreichen sie, unter *Nur diese Geräte* begrenzt du sie weiter.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Zahlen eingeben | „1.500“ heißt bei Gramm und Euro tausendfünfhundert, bei Prozent und Arbeitszeit eineinhalb. Unsinn lehnt die App ab. |
| Gruppe fehlt | Ihre Funktion ist aus. |
| Passwort gewechselt | Deine anderen Geräte sind abgemeldet. |
| HTTPS unter Windows | Den Port gibst du in der Firewall frei, die App zeigt den Befehl. |
| API-Schlüssel | Neue beginnen mit `lh_`, alte mit `ds_` gelten weiter. |
| Gast-Zugang auf altem Stand | Die App gleicht Sperren, Fristen und Löschungen an, lockerer macht sie nichts. |
| Defekte Datenbank des Gast-Zugangs | `gateway.db` beiseitelegen, starten, neu aufbauen. |
| Update-Fenster | Nach *Später* oder Schließen kommt es frühestens am nächsten Tag wieder. *Alle Änderungen ansehen* öffnet die Projektseite. |
| Update scheitert | Die App nennt den Grund und den Weg von Hand; die alte Version läuft wieder. Brach jemand ab, steht „Das Update wurde unterbrochen“ da. |
| Problem per E-Mail | *Per E-Mail senden* öffnet dein Mailprogramm, mit *Bilder hinzufügen* bis zu fünf Bilder. |
| Fotos der Gäste: Formate | JPEG, PNG und WebP. SVG, GIF, animierte Bilder und HEIC nimmt der Gast-Zugang nicht. |
| Fotos der Gäste: Grenzen | Je Foto 6 MB (höchstens 25), 6 je Wunsch (höchstens 20), 30 je Gast und Tag; bis 6000 Pixel Kante und 24 Megapixel. Ändern: `GATEWAY_IMAGE_MAX_MB`, `GATEWAY_IMAGES_PER_WISH`. |
| Fotos ohne Wunsch | Nach 24 Stunden gelöscht. |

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

**Einen KI-Assistenten mit Anmeldung verbinden** (Funktion „Assistenten mit Anmeldung verbinden“, ab Werk aus). Du brauchst keinen API-Schlüssel, aber eine Adresse mit `https://` und ein Admin-Konto. Für Assistenten im Browser oder am Handy muss auch *Zugriff von außen* an sein. Mit einem echten Assistenten noch nicht erprobt.

1. Öffne Layerholm über die `https://`-Adresse. Unter *Einstellungen › Datensicherung &amp; Export › API-Schlüssel und Webhooks › Verbundene Assistenten* steht die Adresse für den Assistenten. Sie endet auf `/mcp`.
2. Trag sie im Assistenten ein und klick dort auf **Verbinden**.
3. Melde dich bei Layerholm an, prüfe Name und Ziel und klick auf **Erlauben**. Erlaube nur, was du selbst gestartet hast. Soll der Assistent auch den Einkaufszettel füllen, setz vorher den Haken.

Der Assistent liest Lager, Drucker, Warteschlange, Drucke mit Kosten und Einkaufszettel. Sein Anbieter erhält diese Daten. Mit **Trennen** endet der Zugriff sofort. Er endet auch, wenn das Konto ein neues Passwort bekommt, ein Admin die Zwei-Faktor-Anmeldung zurücksetzt, jemand das Konto löscht oder ihm die Admin-Rolle nimmt, und nach 90 Tagen ohne Nutzung. Über die Seitenleiste von Home Assistant geht das Verbinden nicht, nimm dort die eigene `https://`-Adresse.

<!--{div .pair style="grid-template-columns:90mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-assistant-consent.jpg" alt="Bildschirmfoto (PC): Die Zustimmung"><figcaption><span class="chip">PC</span>Die Zustimmung</figcaption></figure>

<!--{/div}-->

<!--{div .pair style="grid-template-columns:140mm;justify-content:center"}-->

<figure class="desk"><img src="../booklets/images/desk-step-assistant-list.jpg" alt="Bildschirmfoto (PC): Verbundene Assistenten"><figcaption><span class="chip">PC</span>Verbundene Assistenten</figcaption></figure>

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k23}-->

<!--{div .keep}-->

## 23. Benachrichtigungen und Telegram-Bot

<!--{.lead}-->
Wichtige Ereignisse kommen aufs Handy: über **ntfy**, einen eigenen **Telegram-Bot** oder **E-Mail** (Funktion „E-Mail“).

### Meldungen

**Sicherheitsmeldungen sind immer an** (Melder, Notfall-Knopf, Trockner geht nicht aus). Sie kommen sofort, auch in der Ruhezeit, über jeden eingerichteten Weg. Ist kein Weg eingerichtet, erfährst du von einem Alarm nichts.

<!--{div .step}-->

### Den Weg wählen

Wähle den Weg unter *Einstellungen › Benachrichtigungen &amp; E-Mail* und tippe auf *Testnachricht senden*. Einrichten: Heft „Installation und Einrichtung“, Kapitel 9.

<figure class="desk"><img src="../booklets/images/desk-step-notify-way.jpg" alt="Bildschirmfoto (PC): Die Wahl des Wegs und der Mailserver"><figcaption><span class="chip">PC</span>Die Wahl des Wegs und der Mailserver</figcaption></figure>

<!--{/div}-->

### Was gemeldet wird

| Bereich | Anlässe |
|---|---|
| Druck | Fertig oder abgebrochen (mit Verbrauch, Bild, Knöpfen *Gut · Mängel · Fehldruck*), Pause mit Grund, Teil kann runter, Warnung beim Start (Filament knapp oder falsch), viele Drucker heizen |
| Lager und AMS | Rolle fast leer, Mindestbestand, Trocknen fertig oder empfohlen, lange unbenutzte Rollen, Lager zu feucht, neues AMS oder neue Rolle, verliehene Rolle überfällig |
| Einkauf und Geld | Wunschpreis, günstiger, wieder lieferbar, Mahnung fällig, Liefertermin naht, Monatsbericht |
| Gäste | Neuer oder geänderter Wunsch (ohne Namen und Inhalt), gelöschtes Gast-Konto |
| Geräte und System | Wartung, Drucker im Leerlauf, neue Steckdose oder neue IP, Zertifikat weicht ab, Speicher knapp, Sicherung oder Belegarchiv gescheitert, Virensignaturen veraltet, Gast-Zugang länger weg, neue Version |
| 🛡 Gast-Zugang: Sicherheit | Ab Werk an, auch in der Ruhezeit, ohne Namen, Adressen und Inhalte (Kapitel 27) |

Jede Art schaltest du in den Einstellungen einzeln ab.

<!--{div .step}-->

### Ruhezeit

Eine **Ruhezeit** (z. B. 22–7 Uhr) sammelt alles Normale und schickt es am Morgen.

<figure class="desk"><img src="../booklets/images/desk-step-notify-quiet.jpg" alt="Bildschirmfoto (PC): Die Zeiten der Ruhezeit"><figcaption><span class="chip">PC</span>Die Zeiten der Ruhezeit</figcaption></figure>

<!--{/div}-->

Dringendes kommt sofort: Sicherheitsmeldungen (Rauchmelder, Notfall-Knopf, Trockner), Druckerfehler, Pausen, Abbrüche, Warnungen beim Druckstart, Virenfund, Drucker-Zertifikat, fast voller Speicher, Sicherung, Sicherungsverschlüsselung, Belegarchiv und Gast-Zugang. **Geht eine Meldung nicht raus**, versucht Layerholm es weiter; *Mehr › Status & Updates* zeigt den Fehler.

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

„petg schwarz“ als Text reicht auch. Der Bot antwortet nur dem eingetragenen Chat. Nimm deinen privaten, keine Gruppe: `/fehler` und `/system` zeigen Admin-Wissen. Namen von Gästen, Kunden oder Leihnehmern nennt er nirgends.

<!--{/div}-->

### Verbrauch per Telegram buchen

Ab Werk aus: *Einstellungen › Funktionen › Verbrauch per Telegram buchen*. Schreib dem Bot dann zum Beispiel „40 g vom schwarzen PLA“ oder „verbrauch 40 g rolle 12“. Er zeigt Rolle, Ort und Rest und bucht erst, wenn du auf **Buchen** tippst. Passen mehrere Rollen, wählst du eine aus. Mit **Rückgängig** nimmst du die Buchung zurück, solange sich die Rolle nicht geändert hat. Die Knöpfe gelten 30 Minuten. Buchen kannst du nur in deinem eigenen Chat mit dem Bot, in der Gruppe geht es nicht. Mit einem echten Telegram-Bot noch nicht erprobt.

### E-Mail: Meldungen und Mailserver

Mit der Funktion „E-Mail“ gibt es das Häkchen *Meldungen zusätzlich per E-Mail* (Vorgabe aus).
<!--{div .step}-->

### Mailserver eintragen

<span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail › E-Mail-Versand</span>: Felder ausfüllen, *Speichern*, *Test-Mail an mich* (Heft „Installation und Einrichtung“, Kapitel 9).

<figure class="desk"><img src="../booklets/images/desk-step-mail-server.jpg" alt="Bildschirmfoto (PC): Die Felder für den Mailserver"><figcaption><span class="chip">PC</span>Die Felder für den Mailserver</figcaption></figure>

<!--{/div}-->

**Eigenes Zertifikat (NAS):** Scheitert die Test-Mail daran, vergleiche den Fingerabdruck und tippe auf *Diesem Zertifikat vertrauen*. Passt ein Zertifikat später nicht dazu, bricht die App ab, bevor Benutzer oder Passwort hinausgehen.

<!--{div .tip .warn tight}-->
**Erprobt:** Mailversand mit angeheftetem Zertifikat über den Mailserver eines Synology-NAS. **Ungeprüft:** andere Mailanbieter.
<!--{/div}-->

### Telegram-Gruppe und Druckdatei per Telegram

- **Telegram-Gruppe** (Standard aus): Schreib in der Gruppe **von deinem eigenen Konto** `/gruppe` und bestätige es in der App. Dort gibt es nur einfache Abfragen, ohne Kamera, Kosten, Protokoll, KI und Dateien.
- **Druckdatei per Telegram:** aus dem eigenen Chat eine geslicte Datei (bis 20 MB) schicken, sie landet in der Warteschlange.

### Monatsbericht

Am 1. des Monats kommt per Telegram, ntfy oder E-Mail eine Zusammenfassung des Vormonats. Unter „Sonstige Ausgaben“ stehen auch Hotends, Druckplatten, Wartung und nicht verteilter Versand. Vorschau unter *Einstellungen › Datensicherung &amp; Export*.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| „Fast leer“ | Die Grenze in Gramm stellst du ein. |
| Meldung nicht zustellbar | Neue Versuche nach 1, 5 und 15 Minuten, dann stündlich. Normale verfallen nach drei Tagen, dringende nach 14, mit Eintrag im Protokoll. |
| Empfänger lehnt eine Meldung ab | Die nächsten gehen trotzdem raus, ein Hinweis steht unter *Status & Updates*. |
| Mail-Fehler | Der volle Text steht unter den Knöpfen; Passwort und Empfänger stehen nirgends darin. |
| Unverschlüsselte Verbindung | Die Anmeldung darüber bleibt gesperrt. |
| Verbindung prüfen | *Testnachricht senden*; eine erfolgreiche entfernt den Hinweis unter *Status & Updates*. |
| Nur E-Mail | „E-Mail“ geht auch als einziger Weg. |

<!--{/section}-->

<!--{section .kap #k23b}-->

<!--{div .keep}-->

<!--{style="margin-top:0;font-size:14pt"}-->
### So sehen die Nachrichten aus

<!--{style="max-width:170mm"}-->
Beispiele aus dem Chat mit dem eigenen Bot (Beispieldaten).

<!--{div .tg2}-->

<figure><img src="../booklets/images/tg-one.jpg" alt="Meldung „Druck fertig“ mit Vorschau, Verbrauch je Rolle und Knöpfen zum Bewerten; danach „Teil kann runter“ und die Warteschlange."><figcaption><b>Druck fertig</b> mit Vorschau, Verbrauch je Rolle und Knöpfen zum Bewerten; danach „Teil kann runter“ und die Warteschlange.</figcaption></figure>

<figure><img src="../booklets/images/tg-two.jpg" alt="Meldung „Pause“ mit Grund, /drucker für beide Drucker, Suche „petg blau“, eine freie Frage und Wunschpreis."><figcaption><b>Pause</b> mit Grund, <code>/drucker</code> für beide Drucker, Suche „petg blau“, eine freie Frage und Wunschpreis.</figcaption></figure>

<!--{/div}-->

<!--{/div}-->

<!--{.small style="color:var(--muted)"}-->
Mit Kamera am Drucker kommt ein Foto vom Ergebnis.

<!--{div .tip .warn tight}-->
**Freie Fragen brauchen eine KI** (Kapitel 22). Befehle und kurze Suchen beantwortet der Bot selbst.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #k24}-->

## 24. Sicherung, Papierkorb, Import und Export

<!--{.lead}-->
Die App sichert sich selbst, und Gelöschtes holst du zurück.

<!--{/div}-->

<!--{div .step}-->

### Sicherung: jede Nacht, oder jetzt

Jede Nacht entsteht ein **Sicherungspaket**. Unter <span class="ui">Einstellungen › Datensicherung &amp; Export</span> lädst du es herunter, spielst es zurück oder drückst **Jetzt sichern**.

<figure class="desk"><img src="../booklets/images/desk-step-backup-now.jpg" alt="Bildschirmfoto (PC): Liste der Pakete"><figcaption><span class="chip">PC</span>Liste der Pakete</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Verschlüsseln

Leg ein Passwort fest und drucke den **Wiederherstellungscode** aus. **Passwort und Wiederherstellungscode weg = Sicherung weg.** Bewahre beides getrennt von Layerholm auf.

<figure class="desk"><img src="../booklets/images/desk-step-backup-encryption.jpg" alt="Bildschirmfoto (PC): Was ist wo gesichert"><figcaption><span class="chip">PC</span>Was ist wo gesichert</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Kopie auf das NAS

Schalte *Jede Nacht eine Kopie ablegen* ein und trag Ziel, Benutzer und Passwort ein. So liegt die Sicherung auch außerhalb des Rechners.

<figure class="desk"><img src="../booklets/images/desk-step-backup-nas.jpg" alt="Bildschirmfoto (PC): Ziel auf dem Netzlaufwerk"><figcaption><span class="chip">PC</span>Ziel auf dem Netzlaufwerk</figcaption></figure>

<!--{/div}-->

<!--{div .tip tight}-->
**Deine Verantwortung:** Für Sicherung und Aufbewahrung (Rechnungen in der Regel 8, Bücher 10 Jahre) bist du selbst verantwortlich, die App hilft nur dabei.
<!--{/div}-->

<!--{div .step}-->

### Papierkorb

Gelöschtes bleibt 30 Tage unter <span class="ui">Mehr › Selten gebraucht › Papierkorb</span>. **Zurückholen** bringt es wieder, endgültig löschen darf nur ein Admin.

<figure class="desk"><img src="../booklets/images/desk-step-trash.jpg" alt="Bildschirmfoto (PC): Gelöschtes zurückholen"><figcaption><span class="chip">PC</span>Gelöschtes zurückholen</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Speicherplatz und Aufräumen

*Einstellungen › Speicherplatz* › *Aufräumen mit Auswahl*. Gelöscht wird nur, was du anhakst, nach einer Rückfrage. Belege, Rechnungen und Wunsch-Fotos stehen nicht zur Wahl.

<figure class="desk"><img src="../booklets/images/desk-step-cleanup.jpg" alt="Bildschirmfoto (PC): Speicherplatz"><figcaption><span class="chip">PC</span>Speicherplatz</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Beispieldaten

**🧪 Beispieldaten laden:** Layerholm legt erfundene Daten an, passend zu deiner Nutzungsart: drei Beispieldrucker, Rollen mit belegtem AMS, Drucke, Projekte, eine Warteschlange und Vorrat. Druckst du für andere, kommen Druckwünsche dazu. Verkaufst du, kommen Kunden und drei Rechnungen mit der Nummer BEISPIEL-… dazu (offen, überfällig mit Mahnung, bezahlt). Die Beispieldrucker kannst du einplanen. Sie haben keine Verbindung und starten nichts. Beispiele zählen nicht für Abzeichen und verbrauchen keine Rechnungsnummer. **Beispieldaten entfernen** löscht genau diese Daten. Deine eigenen bleiben. Belege zu Beispielen tragen „Beispiel, keine echte Rechnung“.

<figure class="desk"><img src="../booklets/images/desk-step-demo.jpg" alt="Bildschirmfoto (PC): Beispieldaten entfernen"><figcaption><span class="chip">PC</span>Beispieldaten entfernen</figcaption></figure>

<!--{/div}-->

<!--{div .step}-->

### Import

*Datensicherung &amp; Export › Import*: Wähle, **was** du importierst, dann die Datei (Excel, CSV oder JSON). Prüfe die Vorschau; Dubletten lässt die App aus. Beträge wie „7,-“ oder „€ 7,–“ liest die App als 7 Euro. Preise speichert sie auf den Cent, Gewichte in ganzen Gramm.

<figure class="desk"><img src="../booklets/images/desk-step-import.jpg" alt="Bildschirmfoto (PC): Vorschau beim Import"><figcaption><span class="chip">PC</span>Vorschau beim Import</figcaption></figure>

<!--{/div}-->

| Umzug der Rollen aus | So geht es |
|---|---|
| Spoolman | CSV- oder JSON-Datei wählen, oder *Aus Spoolman …* mit der Adresse in deinem Heimnetz. Layerholm liest nur. |
| Bambuddy | Spulen als CSV exportieren, die App erkennt sie. |
| Eigene Tabelle | Excel oder CSV, Spalten ordnest du zu. |

<!--{div .step}-->

### Alles als ZIP exportieren

**⬇ Alles als ZIP** (nur Admins) liefert Excel und CSV, ohne Zugangsdaten, Benutzer, Fotos und Druckdateien. Zum Wiederherstellen nimmst du die Datensicherung.

<figure class="desk"><img src="../booklets/images/desk-step-export.jpg" alt="Bildschirmfoto (PC): Export"><figcaption><span class="chip">PC</span>Export</figcaption></figure>

<!--{/div}-->

### Zurückspielen und Updates

- **Vorher** sichert die App den aktuellen Stand („Stand vorher“), du kannst es also umkehren.
- **Aktuell bleiben** Konten, Passwörter, Schlüssel, Rechnungen mit Zahlungen und Mahnungen, Projekte und Kunden mit Rechnung und die Zugänge (NAS, E-Mail, Telegram, KI). Gelöschte Gäste und anonymisierte Kunden bleiben gelöscht.
- **Nach einem Update** liegt der alte Stand als `before-update-…` da. Macht die neue Fassung Probleme, nimm den Rückweg aus dem Heft „Installation und Einrichtung“, Kapitel 19 (Linux: `install.sh --rollback --yes`, Windows: „Layerholm Vorige Fassung wiederherstellen“). Spiel nicht von Hand die alte Fassung ein.
- **Daten von vor dem 26.12.2026** nimmt Layerholm nicht mehr an. Stammt deine Anlage oder Sicherung aus so einer Version, spiele sie zuerst in v2026.12.29 ein und aktualisiere dann.

### Zurück auf eine ältere Version

- **Rechte und Passkeys:** Ältere Versionen kennen beides nicht. Ein Konto mit *Nicht erlaubt* gilt dort als *Nur ansehen*: Es ändert nichts, sieht aber auch Material- und Druckkosten. Ein Konto, das nur *Erlaubt* hat, verliert dort das Zusätzliche. Setzt du dort die Zwei-Faktor-Anmeldung zurück, bleiben die Passkeys gespeichert, wiederhole den Reset nach dem Update. Eine dort zurückgespielte Sicherung kann gelöschte Passkeys wiederbringen.
- **Elegoo- und Flashforge-Drucker** stehen dort als Bambu-Drucker ohne Verbindung in der Liste. Trag dort nichts ein und speichere die Karte nicht, dann sind sie nach dem nächsten Update wieder da.
- **Testdrucke** zählt Version 29.12.2026 in ihren Quoten mit, die Markierung bleibt erhalten.

### Verschlüsselung: Warnungen

- Überspringst du das Passwort, liegen die Pakete im Klartext, auch auf dem NAS.
- **Was schon da ist, bleibt offen:** Pakete und `before-…`-Dateien (früher `vorher-…`) von vor dem Einschalten bleiben unverschlüsselt liegen. Sie liegen im Ordner `backups` und auf dem NAS-Ziel. Die Liste markiert sie mit „NICHT verschlüsselt“.
- Das Belegarchiv bleibt immer unverschlüsselt und lesbar.

### Gut zu wissen

| Fall | Was dann gilt |
|---|---|
| Wie lange Sicherungen bleiben | Vorgabe: 7 Tage, 4 Wochen, 12 Monate. |
| Größe und Dauer | Mit 40 Druckern ist die Datenbank nach einem Jahr rund 125 MB groß, ein Nachtpaket etwa genauso. Beim Zurückspielen kann die App einige Sekunden stillstehen. |
| Zurückspielen bricht ab | Die App legt ersetzte Dateien zurück. Ging dabei der Rechner aus, findest du sie in `backups/replaced-files-…`. |
| Zweimal *Jetzt sichern* an einem Tag | Das erste Paket des Tages bleibt als früherer Stand, weitere ersetzt die App. |
| Fotos und Clips | Kommen mit der Komplettsicherung aufs NAS (Standard aus), sonst wöchentlich in ein Medienpaket. |
| Umzug auf einen neuen Rechner | Umzugspaket (*Umziehen*). **Papierkorb und Änderungsprotokoll ziehen nicht mit um**, auch Zeitraffer, Clips für Etiketten und der Druckordner nicht. |
| Ältere Sicherung zurückspielen | Fehlen ihr Listen für Rollen-Fotos, Angebots-Fotos oder Wunsch-Teile, leert die App diese Listen und sagt es. |
| Sicherung vom anderen Gerät | Die NAS-Kopie ist danach aus, bis du sie einschaltest. |
| Ordner gelöscht | Die App legt ihn neu an, die alten Dateien holt das nicht zurück. |
| Sicherung scheitert | Es kommt eine Meldung. |
| Wöchentliche Prüfung | Die App öffnet die neueste Sicherung zur Probe (verschlüsselte nur im Aufbau) und meldet Schäden. |
| Unverschlüsselte Pakete löschen | Der Knopf räumt nur den Ordner `backups`, auf dem NAS löschst du selbst. |
| Passwort und Nachtsicherung | Die Nachtsicherung braucht es nicht, Zurückspielen und Umzug schon. |
| *Alles zurücksetzen* mit Verschlüsselung | Ohne *Einstellungen behalten* verlangt die App den Haken *Verschlüsselung der Sicherungen ausschalten*. |
| Verschlüsselt, aber Klartext zurückspielen | Geht nur nach Warnung und zweiter Bestätigung. |
| Schlüssel unbrauchbar | Die App schreibt keine Sicherung, bis du die Verschlüsselung neu einrichtest oder ausschaltest. |
| Oberfläche startet nicht | Befehl `--encryption-off`, Heft „Installation und Einrichtung“, Kapitel 21. |
| Platte wird voll | Die App meldet es und räumt alte Druckdateien, Zwischenstände, ältere Sicherungen und zuletzt Kamerafotos über 180 Tage auf, die Datenbank nie. Grenzen unter *Speicherplatz*. |
| Datenbank beim Start kaputt | Die App legt sie beiseite und startet leer. **Lege kein neues Konto an**, wähle *Daten einspielen*. |
| Import: Grenzen | 20 MB und 5000 Zeilen je Datei, größere teilst du (jeder Teil mit Überschriftzeile). *Letzten Import zurücknehmen* nimmt nur die letzte Datei zurück, benutzte Einträge bleiben. |
| Import: Reihenfolge | Erst **Drucker**, dann Kosten und Drucke. |
| Import: Rollen und Kosten | Rollen-Zeilen in den Kosten lässt die App aus, damit nichts doppelt zählt. |
| Import: Formeln | Zeichen wie `=` oder `@` am Zellenanfang lässt die App weg. |
| Import: Vorlage | *Vorlage herunterladen* zeigt alle Spalten und Pflichtfelder. |
| *Rückgängig* | Steht direkt nach dem Löschen kurz unten im Bild. |
| Import: Spalte *Anzahl* | Eine 3 legt drei Rollen an. |
| Drucke aus der Historie | Buchen nichts von Rollen ab, zählen aber in den Auswertungen. |
| Komplettsicherung | Alles samt Bibliothek, Druckarchiv und Zeitraffer, ohne die Dateien im Druckordner. Der Zeitplan startet sie nie während eines Drucks. |
| Speicher wird knapp | Es kommt eine Meldung, die App räumt alte Druckdateien und das Archiv auf. Ist die Platte fast voll, speichert sie keine neuen Dateien und Fotos, bucht Drucke aber weiter. |

<!--{div .tip tight}-->
**Installation, Systemanforderungen, Update und alle Einstellungen im Detail** stehen im Heft „Installation und Einrichtung“: vom Container über Drucker, Netzlaufwerk, Telegram, KI und Steckdosen bis zur Fehlersuche.
<!--{/div}-->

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

<div class="faq"><b class="q">Was dürfen die verschiedenen Benutzer?</b><p><b>Admin</b> alles; <b>Werkstatt</b> Lager, Drucke, Einkauf, aber keine Einstellungen, kein Storno und keine Gutschrift (E-Mail-Adressen von Kunden ändert nur ein Admin); <b>Nur ansehen</b> sieht Lager, Drucker und Drucke, aber keine Kunden, Rechnungen und Kalkulation. Gäste haben kein Konto in der App, sie laufen über den Gast-Zugang. Ein Admin kann je Konto unter <b>Rechte je Bereich</b> einzelne Bereiche erlauben oder sperren. → Kapitel 2</p></div>

<div class="faq"><b class="q">Der Drucker verbindet sich nicht („lehnt ab“).</b><p>IP, Seriennummer und LAN-Zugangscode prüfen. Je nach Firmware muss zusätzlich der Entwicklermodus an sein. Dann gehen Bambu-Cloud und Bambu Handy nicht mehr. → Heft „Installation und Einrichtung“, Kapitel 7</p></div>

<div class="faq"><b class="q">„Das wurde gerade schon gebucht …“, was jetzt?</b><p>Die App hat einen Doppelklick erkannt: Dieselbe Eingabe kam beim Druck erfassen oder unter Ware einbuchen binnen weniger Sekunden zweimal an. Es wird nichts doppelt gebucht; sieh erst im Verlauf oder in der Liste nach, bevor du es noch einmal abschickst. → Kapitel 9</p></div>

<div class="faq"><b class="q">Ein Druck wurde nicht automatisch gebucht.</b><p>Unter <b>Drucker › Druck erfassen</b> (oben, „Vom Drucker“) steht der Druck mit dem Grund, z. B. keine passende Rolle eingetragen; ein Knopf führt oft direkt zur Lösung. → Kapitel 9</p></div>

<div class="faq"><b class="q">Geht das auch mit Druckern anderer Hersteller?</b><p>Ja, über Klipper (Moonraker), OctoPrint, PrusaLink und, in der Testphase, Creality K1/K2. Nur lesen kann die App außerdem Raise3D Pro2 sowie, als Beta, Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X. Raise3D, Elegoo und Flashforge sind an keinem echten Gerät geprüft. Drucker ohne Netzwerk trägst du von Hand ein. → Kapitel 7</p></div>

<div class="faq"><b class="q">Wie tausche ich eine Rolle im AMS?</b><p>Im Reiter <b>AMS/CFS</b> (bei reinen Bambu-Druckern heißt er <b>AMS</b>) die Rolle antippen › <b>Rolle wechseln</b>; die App fragt, ob die alte zurück ins Lager kommt. → Kapitel 8</p></div>

<div class="faq"><b class="q">Warum stimmt der Rest einer Rolle nicht?</b><p>Am genauesten ist <b>Wiegen</b> auf der Rollenkarte. Stimmt das Leergewicht der Spule nicht, trägst du es unter <i>Bearbeiten › Leerspule (g)</i> ein. → Kapitel 5</p></div>

<div class="faq"><b class="q">Wie kommt ein Freund an ein Gast-Konto?</b><p>Über den Gast-Zugang: Unter <b>Mehr › Gäste</b> eine Einladung anlegen und den Link schicken. Ohne Gast-Zugang erklärt dir die Seite, wie du ihn einschaltest. → Kapitel 14</p></div>

<div class="faq"><b class="q">Wie setzen sich die Druckkosten zusammen?</b><p>Filament (Preis je Gramm) + Strom (gemessen oder Druckzeit × Watt × Strompreis) + Verschleiß (Anschaffung ÷ Lebensdauer) + Verbrauchsmaterial je Stunde, dazu Kleinteile und ein Fehldruck-Aufschlag, wenn eingestellt. → Kapitel 15 und 19</p></div>

<div class="faq"><b class="q">Ich habe aus Versehen etwas gelöscht.</b><p>Direkt danach gibt es kurz <b>Rückgängig</b>, danach 30 Tage den <b>Papierkorb</b> (Mehr › Selten gebraucht › Papierkorb). → Kapitel 24</p></div>

<div class="faq"><b class="q">Wie sichere ich meine Daten?</b><p>Die App sichert jede Nacht und behält die Sicherungen nach Stufen. Am sichersten zusätzlich die Kopie aufs NAS oder die Komplettsicherung einschalten. → Kapitel 24</p></div>

<div class="faq"><b class="q">Kann ich von unterwegs zugreifen?</b><p>Ja, am einfachsten per VPN ins Heimnetz (z. B. WireGuard an der FRITZ!Box oder Tailscale). Unter Docker und im Add-on nur so. Sonst offen im Internet nur mit HTTPS und Zwei-Faktor-Anmeldung. → Heft „Installation und Einrichtung“, Kapitel 11</p></div>

<div class="faq"><b class="q">Welche Daten gehen an eine Cloud-KI?</b><p>Nur, wenn du unter <b>Einstellungen › KI</b> einen Cloud-Anbieter wählst, und nur, was sie braucht. Bei Bestellmails und Kaufbelegen schwärzt die App vorher Namen, Anschrift, E-Mail, Telefon und IBAN (nicht in jedem Fall sicher, Kaufbelege auf Wunsch auch ungeschwärzt). Beim Etikett-Foto geht das Bild hinaus, bei Telegram-Fragen Bestand, Drucker, Einkaufszettel und Ausgaben. Mit Ollama bleibt alles zu Hause. → Kapitel 22</p></div>

<div class="faq"><b class="q">Darf ich Layerholm weitergeben oder verkaufen?</b><p>Layerholm ist Open Source unter der AGPL-3.0. Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten. Verkaufen ist erlaubt, unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht. Es gibt keine Gewähr. Verbindlich ist der Lizenztext (Dateien LICENSE und NOTICE). Zum Quellcode führt der Link <b>Quellcode</b>, etwa in den Einstellungen, in der Hilfe und bei der Anmeldung. Versionen bis 29.12.2026 bleiben unter MIT.</p></div>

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

1. ESPHome ab Version 2026.11.3 installieren, ältere Fassungen haben Sicherheitslücken in der Einrichtungsseite. Lade die Firmware-Dateien aus der App herunter und leg sie in einen Ordner (im Repository ist es **scale/firmware**).
1. **secrets.example.yaml** als **secrets.yaml** kopieren und mit WLAN-Daten, Adresse deiner App und Geräteschlüssel füllen. Denke dir dazu ein Passwort für das eigene WLAN der Waage (mindestens 8 Zeichen) und eines für Updates aus. Die Datei bleibt bei dir.
1. Die Waage einmal per USB anschließen und `esphome run layerholm-scale.yaml` ausführen. Spätere Updates gehen per WLAN.

<!--{div .tip .warn tight}-->
**Stand der Firmware:** Die Firmware 2.7 wiegt und bucht an der echten Waage, das ist geprüft. Mit Firmware 2.8 wiegt der Entwickler dort Rollen ohne Chip über *Mit Waage wiegen*. Das Wiegen mit Chip ist mit 2.8 noch **ungeprüft**.
<!--{/div}-->

### WLAN der Waage wechseln

Die Waage bekommt dein WLAN beim Flashen. Findet sie es nicht, öffnet sie nach etwa zwei Minuten ihr eigenes WLAN „Waage-Einrichtung“. Unter *Einstellungen › Waage* stehen auf der Karte **WLAN der Waage einrichten** die Schritte und ein QR-Code, der dein Handy dorthin bringt. Dafür gibst du das Passwort des Waagen-WLANs ein (`fallback_ap_password` aus secrets.yaml). Der Code entsteht in deinem Browser, die App speichert das Passwort nicht.

1. Waage einschalten und etwa zwei Minuten warten.
1. Handy mit „Waage-Einrichtung“ verbinden. Öffnet sich keine Seite, rufe http://192.168.4.1/ auf.
1. Dein WLAN wählen (nur 2,4 GHz), Passwort eintragen, speichern.
1. Das neue WLAN auch in secrets.yaml eintragen, sonst nimmt die Waage nach dem nächsten Firmware-Update wieder das alte. Hat die App eine neue Adresse, ändere `app_url` und flashe die Waage neu.

<!--{div .tip .warn tight}-->
Wer das Passwort des Waagen-WLANs kennt, kann der Waage eine andere Firmware aufspielen. Nimm ein langes eigenes. Dieser Weg ist an einer echten Waage ungeprüft.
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
Jemand Unbefugtes ist vielleicht über den Gast-Zugang an Daten gekommen, oder die App hat eine Sicherheitsmeldung geschickt. Das ist eine Gedächtnisstütze und keine Rechtsberatung.

<!--{/div}-->

<!--{div .tip .warn tight}-->
**Stand:** Der Notfall-Knopf und die Sicherheitsmeldungen sind nur mit Attrappen und gegen einen lokalen Gast-Zugang getestet, nicht mit echtem Router, Proxmox und Gästen. Probiere den Knopf vorher einmal aus.
<!--{/div}-->

<!--{div .step}-->

### Woran du es merkst

Die Meldungsart **Gast-Zugang: Sicherheit** ist ab Werk an, kommt auch in der Ruhezeit und nennt weder Namen noch Adressen.

<figure class="desk"><img src="../booklets/images/desk-step-alert-switch.jpg" alt="Bildschirmfoto (PC): Die Meldungsart für den Gast-Zugang"><figcaption><span class="chip">PC</span>Die Meldungsart für den Gast-Zugang</figcaption></figure>

<!--{/div}-->

Auslöser:

- Viele Fehlversuche bei der Anmeldung oder ein gesperrtes Gast-Konto.
- Schadsoftware in einer Datei oder ein ausgefallener Virenscan.
- Ein Gast-Konto mit mehr als 600 Abrufen je Stunde.
- Der Gast-Zugang kann Daten der App lesen (Selbsttest).
- Geänderte Programmdateien ohne neue Version.

<!--{.small}-->
Die Meldungen zeigen Auffälligkeiten. Sie beweisen keinen Einbruch, und ein Einbruch, der nichts davon auslöst, bleibt unsichtbar.

<!--{div .step}-->

### Schritt 1: Gast-Zugang sperren

1. Öffne <span class="ui">Mehr › Gäste</span> und dort **Notfall: Datenpanne** (nur für Admins).
1. Tippe **Gast-Zugang sperren** und bestätige die Frage auf der Seite.
1. Schließe zusätzlich im **Router die Portfreigabe für Port 443**. So ist der Gast-Zugang von außen zu, auch wenn er selbst nicht antwortet.

Die App beendet alle Gast-Sitzungen und offenen Einladungen und stellt den Zugang von außen aus. Gäste lesen „Vorübergehend geschlossen“, auch im Heimnetz. Die Sperre bleibt nach einem Neustart. Der Gast-Zugang öffnet sich nie von selbst.

<figure class="desk"><img src="../booklets/images/desk-step-lock.jpg" alt="Bildschirmfoto (PC): Die Frage vor dem Sperren"><figcaption><span class="chip">PC</span>Die Frage vor dem Sperren</figcaption></figure>

<!--{/div}-->

### Schritt 2: Nichts löschen, Spuren sichern

Lösche keine Gäste, spiele den Gast-Zugang nicht neu ein und räume nichts auf, bevor du gesichert hast:

| Sichern | So geht es |
|---|---|
| Seite *Mehr › Gäste* | Screenshot mit der Gästeliste und dem Bereich Notfall |
| Protokoll des Gast-Zugangs | Im Container des Gast-Zugangs (`journalctl` liest das Systemprotokoll): `journalctl -u layerholm-gateway --no-pager --since "7 days ago" > gast-zugang-protokoll.txt` |
| Ganzer Container | Auf dem Proxmox-Host (`vzdump` ist die Sicherung von Proxmox): `vzdump NUMMER --mode snapshot --compress zstd --storage NAME`. Ersetze `NUMMER` durch die Nummer des Containers für den Gast-Zugang und `NAME` durch deinen Speicher. |

Kopiere die Dateien an einen Ort, auf den der Gast-Zugang keinen Zugriff hat.

### Schritt 3: Umfang klären

- **Was liegt im Gast-Zugang?** Gast-Konten mit Name und Kennwort-Prüfwert, Druckwünsche, Nachrichten, Fotos und hochgeladene Dateien, außerdem IP-Adressen im Anmeldeprotokoll, Zwei-Faktor-Geheimnisse und Ersatzcodes, Sitzungen und Einladungen.
- **Wann und wer?** Seit wann und bis wann war der Gast-Zugang offen, war „Zugang von außen“ an? Welche Gäste sind betroffen, und welche Daten von ihnen? Lies dazu das gesicherte Protokoll.
- **Notiere, wann du es bemerkt hast.** Davon hängen Fristen ab.

<!--{div .step}-->

### Schritt 4: Gäste informieren

Kopiere die Textvorlage (**Text kopieren**) und fülle die eckigen Klammern aus.

<figure class="desk"><img src="../booklets/images/desk-step-locked.jpg" alt="Bildschirmfoto (PC): Gesperrter Zugang: „Sperre aufheben“ und die Textvorlage"><figcaption><span class="chip">PC</span>Gesperrter Zugang: „Sperre aufheben“ und die Textvorlage</figcaption></figure>

<!--{/div}-->

### Schritt 5: Meldepflicht prüfen

Nutzt du den Gast-Zugang nur privat, gilt meist keine Meldepflicht an die Behörde. Nutzt du ihn für **Kunden** und besteht ein Risiko für sie, musst du die Datenpanne in der Regel **innerhalb von 72 Stunden** nach Bekanntwerden der zuständigen Datenschutz-Aufsichtsbehörde melden. Ob das bei dir so ist, klärst du bei der Behörde deines Bundeslands oder bei einer Beratung.

<!--{div .together}-->

### Schritt 6: Ursache beheben und Sperre aufheben

1. Behebe die Ursache: Kennwörter ändern, Gast-Zugang und App aktualisieren, betroffene Konten löschen. Neu einladen geht erst, nachdem du die Sperre aufgehoben hast.
1. Tippe im Bereich Notfall auf **Sperre aufheben** (Bild bei Schritt 4). Das hebt nur die Sperre auf: „Zugang von außen“ bleibt aus, offene Einladungen bleiben ungültig.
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
Außerdem ohne eigene Zeichnung hier: Creality K1, K2, K2 Plus und K2 Pro (Testphase), Raise3D Pro2 und Pro2 Plus (nur lesen), Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X (Beta, nur lesen, ungeprüft) und Snapmaker U1 über Klipper. Hier fehlt auch der Bambu Lab P1P (offener Rahmen); die App zeichnet ihn. Der K2 ist teilweise an einem echten Gerät geprüft, die anderen hier genannten nicht (Kapitel 7).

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