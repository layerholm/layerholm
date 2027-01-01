<!--{div .md-only}-->

# Layerholm vorgestellt

Was hier steht: Die Werkstatt-App auf neun Seiten, zum Weitergeben an Freunde oder den Verein. Was woanders steht: Die ersten Schritte in [quickstart.md](quickstart.md), die Bedienung in [handbook.md](handbook.md), Installation und Einrichtung in [setup.md](setup.md).

<!--{/div}-->

<!-- 1 · Titel -->

<!--{section .page .cover #p1}-->

<img class="logo" src="../layerholm/public/layerholm-logo-horizontal-dark.svg" alt="Layerholm">

# Deine 3D-Druck-Werkstatt, <em>sortiert.</em>

<!--{div .sub tight}-->
Die Werkstatt-App für deine 3D-Drucker: Rollen, Kleinteile, Düsen, Wartung, Kosten und Druckwünsche an einem Ort. Sie läuft bei dir zu Hause, ohne Cloud-Konto.
<!--{/div}-->

<div class="chips"><span>Kostenlos</span><span>Open Source (AGPL-3.0)</span><span>Selbst gehostet</span><span>Kein Abo</span><span>Für PC, Tablet und Handy</span></div>

<!--{div .shot .image}-->

<img src="../booklets/images/vdesk-ams.jpg" alt="AMS-Übersicht eines H2C mit zwei AMS 2 Pro und einem AMS HT">

<!--{/div}-->

<!--{div .phone .tel}-->

<img src="../booklets/images/vmob-printer.jpg" alt="Drucker auf dem Handy">

<!--{/div}-->

<div class="stack"><i></i><i></i><i></i></div>

<!--{div .status tight}-->
Layerholm vorgestellt · Stand Januar 2027 · Alle Bilder zeigen Beispieldaten und simulierte Drucker.
<!--{/div}-->

<!--{/section}-->

<!-- 2 · Mehr als Filament -->

<!--{section .page #p2}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Mehr als eine Filamentverwaltung
<!--{/div}-->

## Filament ist nur ein Teil davon.

<!--{div .areas}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-small-parts.jpg" alt="Kleinteile mit Bestand und Mindestmenge" style="margin-top:-31.2mm"></div>

### Kleinteile

Schrauben, Magnete, Einschmelzmuttern und Kugellager mit Bestand und Mindestmenge. Braucht ein Druck vier Magnete, rechnet Layerholm sie in die Kosten ein und zeigt dir vorher, was fehlt.

<!--{/div}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-hotends.jpg" alt="Düsen im Lager und im Drucker" style="margin-top:-20mm"></div>

### Düsen, Druckplatten, Ersatzteile

Du siehst, was im Drucker steckt, was im Schrank liegt und was du nachkaufen musst.

<!--{/div}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-maintenance.jpg" alt="Wartung mit fälliger Aufgabe" style="margin-top:-19.6mm"></div>

### Wartung

Layerholm erinnert dich nach Druckstunden und bucht das Ersatzteil ab.

<!--{/div}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-step-cost-breakdown.jpg" alt="Kosten eines Drucks mit Aufschlüsselung" style="margin-top:-0mm"></div>

### Was ein Druck wirklich kostet

Filament, Strom, Verschleiß und Kleinteile in einer Zahl.

<!--{/div}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-wishes.jpg" alt="Druckwünsche mit Rückfrage und Antwort" style="margin-top:-31mm"></div>

### Druckwünsche

Freunde und Kunden tragen ihre Wünsche auf einer eigenen Seite ein. Zugang zu deiner App bekommen sie dabei nicht.

<!--{/div}-->

<!--{div}-->

<div class="pic"><img src="../booklets/images/desk-step-invoice-preview.jpg" alt="Vorschau einer Rechnung" style="margin-top:-38.5mm"></div>

### Vom Angebot bis zur Rechnung

Für alle, die ihre Drucke verkaufen. Zum Ausprobieren gibt es einen Testmodus.

<!--{/div}-->

<!--{/div}-->

<!--{div .problem style="margin-top:6mm; border-left-color: var(--orange);" tight}-->
**Du brauchst nur das Rollenlager?** Dann schalte den Rest unter Einstellungen › Funktionen aus. Was aus ist, verschwindet aus dem Menü.
<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>2</span></div>

<!--{/section}-->

<!-- 3 · Lager -->

<!--{section .page #p3}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Filamentlager
<!--{/div}-->

## Welche Rolle liegt wo, und wie viel ist noch drauf?

<!--{div .shot .crop style="margin-top:5mm; aspect-ratio: 2880 / 1800;"}-->

<img src="../booklets/images/vdesk-stock.jpg" alt="Lager mit Rollen, Filtern und Hinweisen" style="width:100%; left:0; top:0;">

<!--{/div}-->

<!--{div .cols-2 style="grid-template-columns: 1fr 46mm; margin-top: 7mm;"}-->

<!--{div}-->

<!--{.points}-->
- **Rest auf das Gramm.** Das AMS meldet, die App rechnet jeden Druck ab. Eine selbstgebaute ESP32-Waage liest das Restgewicht, wenn du die Rolle auflegst.
- **Hinweise, bevor es knapp wird.** Mindestbestand, Trocknen offener Rollen, Einkaufszettel. Zur Inventur gehst du das Regal mit dem Handy durch.
- **Lagerort und Etiketten.** QR-Deckel und Fachschilder druckst du selbst als 3MF. Die Aufkleber lassen sich per NFC beschreiben.
- **Druckwerte je Filament.** K-Wert, Flow-Ratio, Temperaturen und Tempo, je Düse gespeichert. Die App liest auch deine Filamentprofile aus Bambu Studio, OrcaSlicer, PrusaSlicer, SuperSlicer und Cura.

<!--{div .shot .crop style="margin-top:4mm; aspect-ratio: 950 / 224;"}-->

<img src="../booklets/images/desk-step-calibration.jpg" alt="Gespeicherte Druckwerte eines Filaments für zwei Düsen" style="width:100%; left:0; top:-50%;">

<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<img src="../booklets/images/vmob-spool.jpg" alt="Rolle mit Rest, Preis, Ort und letzten Drucken">

<!--{/div}-->

<!--{div .cap tight}-->
Eine Rolle: Rest, Ort, Preis und die letzten Drucke damit.
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>3</span></div>

<!--{/section}-->

<!-- 4 · Drucker & AMS -->

<!--{section .page #p4}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Drucker und AMS
<!--{/div}-->

## Ein Blick auf den Drucker, ohne aufzustehen.

<!--{div .shot .crop style="margin-top:2mm; aspect-ratio: 2237 / 875;"}-->

<img src="../booklets/images/vdesk-printer.jpg" alt="H2C beim Druck mit zwei Düsen" style="width:128.74%; left:-25.8%; top:-57.4%;">

<!--{/div}-->

<!--{div .shot .crop style="margin-top:2mm; aspect-ratio: 2237 / 800;"}-->

<img src="../booklets/images/vdesk-ams.jpg" alt="AMS-Ansicht mit zwei AMS 2 Pro, AMS HT und Filamentweiche" style="width:128.74%; left:-25.8%; top:-70%;">

<!--{/div}-->

<!--{div .cols-2 style="grid-template-columns: 1fr 1fr; margin-top: 6mm;"}-->

<!--{.points}-->
- **H2C mit zwei Düsen.** Die App zeigt, welches Hotend in welcher Düse sitzt, und führt den Düsenwechsler mit.
- **Beliebig viele AMS.** Das Bild zeigt ein Beispiel mit drei Einheiten, zwei AMS 2 Pro und ein AMS HT, mit Füllstand, Feuchte und dem Weg zur Düse samt Filamentweiche. Die App zeigt so viele Einheiten, wie dein Drucker meldet.
- **Druck erkannt, Rolle abgebucht.** Du tippst nichts ab.

<!--{.points}-->
- **Strom mitzählen.** Mit einer schaltbaren Steckdose (Shelly, Tasmota, FRITZ!DECT oder über Home Assistant) misst die App den Verbrauch je Druck.
- **Nachricht aufs Handy.** Optional per Telegram, ntfy oder E-Mail, wenn der Druck fertig ist.
- **Steuern ist ab Werk aus.** Pause, Abbrechen und Datei senden schaltest du selbst ein.

<!--{/div}-->

<!--{div .status-box tight}-->
**Was getestet ist:** Bambu Lab H2C, AMS HT und AMS 2 Pro liefen an echten Geräten, der Creality K2 teilweise. Andere Bambu-Modelle, Klipper, OctoPrint, PrusaLink, Creality K1 und Raise3D sind vorbereitet und ungeprüft. Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X: Beta, nur lesen, ungeprüft.
<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>4</span></div>

<!--{/section}-->

<!-- 5 · Gäste -->

<!--{section .page #p5}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Gäste und Druckwünsche
<!--{/div}-->

## Freunde wünschen. Du entscheidest.

<!--{.lead}-->
Der Gast-Zugang ist ein zweites, kleines Programm mit eigener Datenbank. Gäste melden sich dort an. Sie kommen nie an deine App, dein Lager oder deine Drucker.

<!--{div .shot .crop style="margin-top:5mm; aspect-ratio: 2237 / 1010;"}-->

<img src="../booklets/images/vdesk-wishes.jpg" alt="Druckwünsche mit Rückfrage und Antwort" style="width:128.74%; left:-25.8%; top:-62.4%;">

<!--{/div}-->

<!--{div .cap tight}-->
**Deine Sicht:** Wünsche, Rückfragen, Annehmen oder Ablehnen.
<!--{/div}-->

<!--{div .cols-2 style="grid-template-columns: 50mm 1fr; margin-top: 6mm;"}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1240; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-guest.jpg" alt="Gast-Ansicht mit Wünschen und Status" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Sicht des Gasts:** eigene Wünsche, Status, neue Nachrichten.
<!--{/div}-->

<!--{/div}-->

<!--{.points}-->
- **Einladung per Link.** Jeder Gast bekommt ein eigenes Konto und eine feste Anmeldeadresse als Lesezeichen.
- **Wunsch mit Foto oder Link.** Zweck und Wunschtermin gehören dazu.
- **Nachrichten je Wunsch.** Du fragst nach, der Gast antwortet an derselben Stelle.
- **„Was kostet das?“** rechnet Filament, Strom, Verschleiß und Verbrauchsmaterial für den Wunsch.
- **Annehmen.** Der Wunsch landet in der Warteschlange, oder du machst ein Projekt daraus.
- **Gäste können ihr Konto selbst löschen.** Dann löscht die App Konto, Wünsche und Dateien, auch angenommene. Was du schon gedruckt hast, bleibt ohne Namen in deiner Übersicht.
- **Den Zugang von außen wählst du.** Aus, mit Zwei-Faktor-Code oder mit sicherem Passwort. Bei einer Datenpanne sperrt ein Knopf den Gast-Zugang.

<!--{/div}-->

<!--{div .status-box tight}-->
**Wichtig:** Der Gast-Zugang ist ab Werk aus. Du kannst ihn auch nur im Heimnetz betreiben. Für Zugriff von außen brauchst du HTTPS, etwa über einen Reverse-Proxy (Zwischenserver). Beim Autor lief er aus dem Internet mit echten Gästen. Fotos und Dateien haben echte Gäste noch nicht angehängt. Lade zuerst nur Testgäste ein.
<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>5</span></div>

<!--{/section}-->

<!-- 6 · Kosten und Planung -->

<!--{section .page #p6}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Kosten, Warteschlange, Einkauf
<!--{/div}-->

## Was hat der Druck gekostet? Was passt als Nächstes?

<!--{div .shot .crop style="margin-top:5mm; aspect-ratio: 2237 / 880;"}-->

<img src="../booklets/images/vdesk-analysis.jpg" alt="Ausgaben &amp; Verbrauch nach Kategorie" style="width:128.74%; left:-25.8%; top:-43.3%;">

<!--{/div}-->

<!--{div .cols-2 style="grid-template-columns: 1fr 50mm; margin-top: 6mm;"}-->

<!--{div}-->

<!--{.points}-->
- **Kosten je Druck.** Filament, Strom, Verschleiß und Verbrauchsmaterial, dazu Auswertung nach Monat, Material und Drucker.
- **Fehldrucke zählen mit.** Ausschuss und Gründe stehen in der Statistik, dazu Monats- und Jahresrückblick.
- **Warteschlange.** Die App prüft, ob die Farben der Datei im AMS stecken, und empfiehlt einen Drucker.
- **Einkauf.** Einkaufszettel, Preis je Kilo, Preisprüfung in deinen Shops, Bestellmails einlesen.
- **Auf Vorrat und auf Bestellung.** Fertige Teile und Auftragszettel, ab Werk aus.

<!--{div .shot .crop style="margin-top:6mm; aspect-ratio: 2237 / 732;"}-->

<img src="../booklets/images/vdesk-queue.jpg" alt="Warteschlange mit Druckwunsch und Druckerempfehlung" style="width:128.74%; left:-25.8%; top:-38.25%;">

<!--{/div}-->

<!--{div .cap tight}-->
Die Warteschlange empfiehlt den Drucker, auf dem Filament und Düse passen.
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<img src="../booklets/images/vmob-what-costs.jpg" alt="Schnell rechnen: Was kostet das?">

<!--{/div}-->

<!--{div .cap tight}-->
Für Anfragen: Gewicht, Zeit, Strom, Rundung.
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{div .status-box style="margin-top:6mm" tight}-->
**Schätzwerte:** Kosten, Restmengen und Preise sind Schätzungen. Rechnungen, Mahnungen und E-Rechnung gibt es als optionale Funktion. Layerholm ist kein zertifiziertes Buchhaltungsprogramm und ersetzt keine Steuerberatung.
<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>6</span></div>

<!--{/section}-->

<!-- 7 · Installation und Kosten -->

<!--{section .page #p7}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Installation und Preis
<!--{/div}-->

## Kostenlos, und die Daten bleiben bei dir.

<!--{div .price}-->

<!--{div .gross tight}-->
0 €<small>Open Source, AGPL-3.0</small>
<!--{/div}-->

**Kein Konto, kein Abo, kein Spendenknopf.** Layerholm ist ein privates Hobbyprojekt und sendet keine Nutzungsdaten an die Autoren. Von selbst sucht eine neue Installation nur nach neuen Versionen (abschaltbar). Filament-Datenbank und Bambu-Fehlertexte lädt sie erst bei Bedarf. Alles andere, etwa Telegram, geht nur raus, wenn du es nutzt. Du darfst es ändern und weitergeben, geänderte Fassungen nur mit offenem Quellcode. Gewerbliche Nutzung geht ebenfalls, auf eigenes Risiko.

<!--{/div}-->

<!--{.table-wrap}-->
| Du hast | So installierst du |
|---|---|
| Proxmox | Skript in der Shell des Knotens legt einen Debian-Container an: `bash proxmox-install.sh` |
| Debian, Ubuntu, Raspberry Pi | Paket entpacken, `sudo bash layerholm/install.sh` |
| NAS oder Docker | Synology, QNAP, Unraid, TrueNAS: `docker-compose.yml` als Projekt starten |
| Home Assistant OS | App (früher Add-on) über die Repository-Adresse oder aus `layerholm-ha-addon.tar.gz` |
| Windows | `Layerholm-Setup.exe` startet die App als Dienst, Node.js ist dabei |

<!--{div .steps}-->

<div><div class="z">1</div><b>Installieren</b><p>Paket holen, ein Befehl oder das Setup. Danach öffnest du die App im Browser, Port 3000.</p></div>

<div><div class="z">2</div><b>Drucker verbinden</b><p>Bei Bambu Lab trägst du Adresse, Seriennummer und Zugangscode ein. Das AMS erscheint von selbst.</p></div>

<div><div class="z">3</div><b>Rollen erfassen</b><p>Danach läuft das meiste beim Drucken mit. Was du nicht brauchst, schaltest du unter Funktionen ab.</p></div>

<!--{/div}-->

<!--{div .status-box style="margin-top:7mm" tight}-->
**Wie gut erprobt:** Ein Proxmox-Container mit Debian 12 läuft beim Autor seit November täglich. Windows 11 (Setup, Update, Rückweg, Deinstallation) und Docker auf Debian 12 liefen auf Testrechnern, nicht im Dauerbetrieb. Das Home-Assistant-Add-on lief in einer Test-VM. Ungeprüft sind ARM und NAS, Ubuntu und der Raspberry Pi. Kommt eine neue Version, zeigt die App sie dir an. Updates behalten deine Daten. Mach vorher eine Sicherung.
<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt</span><span>7</span></div>

<!--{/section}-->

<!-- 8 · Darstellung und Handy -->

<!--{section .page #p8}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Darstellung und Handy
<!--{/div}-->

## Eine App für Werkbank und Hosentasche.

<!--{.lead}-->
Layerholm läuft im Browser, am PC genauso wie am Handy. Die Darstellung wählst du selbst: hell oder dunkel, dazu mehrere Stile wie Hoher Kontrast oder Nachtmodus Rot. Am schmalen Bildschirm brechen die Knopfreihen um, nichts überlappt.

<!--{div style="display:grid; grid-template-columns: repeat(4, 1fr); gap: 5mm; margin-top: 8mm;"}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-light.jpg" alt="Lager am Handy, Stil Hell" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Hell**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-dark.jpg" alt="Lager am Handy, Stil Dunkel" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Dunkel**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-night.jpg" alt="Lager am Handy, Stil Nachtmodus Rot" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Nachtmodus Rot**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-mac.jpg" alt="Lager am Handy, Stil Mac-ähnlich" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Mac-ähnlich**
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{div style="display:grid; grid-template-columns: repeat(4, 1fr); gap: 5mm; margin-top: 4mm;"}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-contrast.jpg" alt="Lager am Handy, Stil Hoher Kontrast" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Hoher Kontrast**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-glass.jpg" alt="Lager am Handy, Stil Glas" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Glas**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-workshop.jpg" alt="Lager am Handy, Stil Werkstatt" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Werkstatt**
<!--{/div}-->

<!--{/div}-->

<!--{div}-->

<!--{div .phone}-->

<!--{div style="aspect-ratio: 780 / 1300; position: relative; overflow: hidden; border-radius: 4.3mm;"}-->

<img src="../booklets/images/vmob-style-win.jpg" alt="Lager am Handy, Stil Windows 11" style="position:absolute; top:0; left:0; width:100%; border-radius:0;">

<!--{/div}-->

<!--{/div}-->

<!--{div .cap tight}-->
**Windows 11**
<!--{/div}-->

<!--{/div}-->

<!--{/div}-->

<!--{.points style="margin-top: 5mm;"}-->
- **QR-Codes scannen.** Das Symbol oben rechts öffnet die Kamera, danach die Rolle oder das Fach.
- **Zum Startbildschirm hinzufügen.** Dann startet Layerholm wie eine App.
- **Dieselben Funktionen wie am PC.** Nur die Menüs rücken in eine Leiste am unteren Rand.

<div class="fuss"><span>Layerholm vorgestellt · Alle Bilder zeigen Beispieldaten</span><span>8</span></div>

<!--{/section}-->

<!-- 9 · Grenzen -->

<!--{section .page #p9}-->

<div class="layers"><i></i><i></i><i></i></div>

<!--{div .kicker tight}-->
Grenzen
<!--{/div}-->

## Was Layerholm nicht ist, und was noch niemand geprüft hat.

<!--{div .tested}-->

<!--{div .yes}-->

### An echten Geräten getestet

- Bambu H2C, AMS 2 Pro, AMS HT
- Kamera und Zeitraffer am H2C
- Creality K2 teilweise
- Shelly (auch AMS trocknen), Stromzähler, PV
- Waage, mit und ohne NFC-Chip
- NFC (Android), USB-Scanner, QR, Scannen mit iPhone, Inventur
- Telegram-Bot, Meldungen ausblenden
- Mail über ein Synology-NAS
- Gast-Zugang aus dem Internet, mit Gästen
- Proxmox, Debian 12, Updates

<!--{/div}-->

<!--{div .no}-->

### Vorbereitet, ungeprüft

- Andere Bambu-Modelle wie P1S
- Klipper, OctoPrint, PrusaLink
- Creality K1, Raise3D, Snapmaker U1
- Elegoo Centauri Carbon, Flashforge AD5M, AD5M Pro, AD5X (Beta, nur lesen)
- Datei senden, Pause, AMS-Fach vom Handy
- Zeitleiste, Spülung, Preis-Sensor, HA-Sensoren
- Etikettendrucker, nachgebaute Waage
- Bluetooth-Scanner, Scannen mit Android
- Eigene Trockner, Notfall-Knopf, Leerlauf-Aus
- App auf dem iPhone (Gast-Zugang: Text, Links gehen)
- Fotos und Dateien von echten Gästen
- ARM, Raspberry Pi, App auf NAS, Ubuntu
- Add-on und Windows auf Dauer, ghcr.io auf ARM und NAS

<!--{/div}-->

<!--{/div}-->

<!--{style="margin-top:4mm"}-->
Rechnungen, Mahnungen, Kunden, Modellbibliothek, Webhooks, API-Schlüssel und die neuen Funktionen laufen bisher nur in automatischen Tests.

<!--{div .limits}-->

<!--{div}-->

### Ein Hobbyprojekt

Layerholm entsteht in der Freizeit. Es gibt keine Support-Zusage und keine Gewähr.

<!--{/div}-->

<!--{div}-->

### Mit KI gebaut

Claude von Anthropic schrieb den Code. Tests und Prüfläufe finden nicht alles.

<!--{/div}-->

<!--{div}-->

### Kein Buchhaltungsprogramm

Prüfe Rechnungen, Steuern und Fristen selbst. Kosten sind Schätzungen.

<!--{/div}-->

<!--{div}-->

### Drucker nie unbeaufsichtigt

Steuerfunktionen und Steckdosen-Schalten sind ab Werk aus. Eine Steckdose ersetzt keinen Rauchmelder.

<!--{/div}-->

<!--{div}-->

### Gewerblich auf eigenes Risiko

Wer Layerholm im Geschäft nutzt, trägt Verantwortung für Rechnungen, Steuern, Datenschutz und verkaufte Teile selbst.

<!--{/div}-->

<!--{div}-->

### Du bist Betreiber

Updates, Sicherungen und der Zugang von außen liegen bei dir. Port 3000 gehört nie direkt ins Internet.

<!--{/div}-->

<!--{/div}-->

<!--{div .with}-->

### Probier es aus und sag, was hakt.

Installiere es auf einem Testrechner, leg ein paar Rollen an und verbinde einen Drucker. Fehler meldest du in der App unter **Mehr › Problem melden** oder im GitHub-Projekt.

Download und Quelltext: GitHub-Projekt Layerholm, Bereich **Releases**.

<!--{/div}-->

<div class="fuss"><span>Layerholm vorgestellt · Alle Bilder zeigen Beispieldaten</span><span>9</span></div>

<!--{/section}-->