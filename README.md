# Layerholm

Was hier steht: was Layerholm ist, welche Funktionen es hat und wie du es auf deinen Rechner bringst. Was woanders steht: Einrichtung und Update in [layerholm/INSTALLATION.md](layerholm/INSTALLATION.md), Sicherheit in [SECURITY.md](SECURITY.md), Haftung in [docs/legal/DISCLAIMER.md](docs/legal/DISCLAIMER.md), Entwicklung in [CONTRIBUTING.md](CONTRIBUTING.md).

*Alles, was hinter deinen Drucken steckt. Deine Werkstatt bleibt zu Hause.*

**Die Werkstatt-App für 3D-Drucker. Sie läuft bei dir zu Hause, ohne Cloud-Konto, gebaut von einem Maker für Maker.**

### Filament ist nur ein Teil davon

- **Kleinteile:** Schrauben, Magnete, Einschmelzmuttern und Kugellager mit Bestand und Mindestmenge. Braucht ein Druck vier Magnete, rechnet Layerholm sie in die Kosten ein und zeigt dir vorher, was fehlt.
- **Düsen, Druckplatten und Ersatzteile:** Du siehst, was im Drucker steckt, was im Schrank liegt und was du nachkaufen musst.
- **Wartung:** Layerholm erinnert dich nach Druckstunden und bucht das Ersatzteil ab.
- **Was ein Druck wirklich kostet:** Filament, Strom, Verschleiß und Kleinteile in einer Zahl.
- **Druckwünsche:** Freunde und Kunden tragen ihre Wünsche auf einer eigenen Seite ein. Zugang zu deiner App bekommen sie dabei nicht.
- **Vom Angebot bis zur Rechnung:** für alle, die ihre Drucke verkaufen.

Du brauchst nur das Rollenlager? Dann schalte den Rest aus.

<table>
  <tr>
    <td align="center" width="33%"><img src="booklets/images/desk-small-parts.jpg" alt="Kleinteile mit Bestand und Mindestmenge" width="270"><br><sub><b>Kleinteile:</b> was da ist und was knapp wird</sub></td>
    <td align="center" width="33%"><img src="booklets/images/desk-maintenance.jpg" alt="Wartung mit fälliger Aufgabe" width="270"><br><sub><b>Wartung:</b> was am Drucker fällig ist</sub></td>
    <td align="center" width="33%"><img src="booklets/images/desk-wishes.jpg" alt="Druckwünsche mit Rückfrage und Antwort" width="270"><br><sub><b>Druckwünsche:</b> alles an einer Stelle</sub></td>
  </tr>
</table>

> **Wie Layerholm entstanden ist**
>
> Am Anfang wollte ich wissen, welche Rollen im Regal liegen und wie viel noch drauf ist. Ich brauchte eine einfache
> Filamentverwaltung. Dann kam eins zum anderen: Was steckt gerade im AMS? Was hat der Druck gekostet? Wann ist die
> nächste Wartung fällig? Was muss ich nachbestellen? Irgendwann wollten Freunde und der Verein auch etwas gedruckt
> haben. Mit jeder Frage wuchs die App, und aus der Filamentverwaltung wurde Layerholm.
>
> Seitdem will ich **ein Programm für alles rund um den 3D-Druck** statt fünf Programmen und Zettelwirtschaft. Das Ziel
> ist hoch gesteckt. Ich hoffe, dir gefällt, was daraus geworden ist.
>
> **Komplett mit KI gebaut:** Den gesamten Code hat Claude von Anthropic mit mir geschrieben. Ich habe getestet, was
> sich testen ließ: mit automatischen Tests, Prüfläufen und echten Druckern. Trotzdem kann noch etwas haken.
> **Fällt dir ein Fehler oder etwas Unlogisches auf, melde es bitte** (in der App über den Käfer oben oder unter *Mehr › Problem melden*, oder hier
> unter [Issues](../../issues)). Ideen und Vorschläge sind jederzeit willkommen.

### Wächst mit dir mit

Du bestimmst, wie viel Layerholm du brauchst. Wenn du willst, nutzt du die App nur fürs Filament: Rollen, Reste, Lagerorte.
Mit der Zeit schaltest du mehr dazu: Drucker und AMS live, Kosten je Druck, Einkauf, Wartung, Warteschlange und
Modell-Bibliothek, bis hin zu **Kunden, Angeboten, Rechnungen und Mahnungen**. Du schaltest jeden Bereich unter
*Einstellungen › Funktionen* ein oder aus. Was du nicht nutzt, verschwindet aus dem Menü.

Layerholm verwaltet einen oder mehrere Drucker: Bambu Lab (LAN), Klipper (Moonraker), OctoPrint und PrusaLink.
Du bedienst es als Web-App (PWA) auf PC und Handy. Installiert wird es in einem kleinen Linux-Container
(zum Beispiel Proxmox-LXC mit Debian) oder auf einem der anderen Wege unter *Installation*.

### 👀 Erst mal anschauen

**[Neu hier? Der Schnellstart, vier Seiten (PDF)](layerholm/public/schnellstart.pdf)** · [Layerholm in 2 Minuten: die Vorstellung (PDF)](layerholm/public/vorstellung.pdf) · [Installation und Einrichtung (PDF)](layerholm/public/einrichtung.pdf) · [Handbuch (PDF)](layerholm/public/handbuch.pdf)

<table>
  <tr>
    <td align="center" width="33%"><img src="booklets/images/mob-stock.jpg" alt="Lager: alle Rollen mit Farbe, Rest und Lagerort" width="240"><br><sub><b>Lager:</b> jede Rolle mit Rest und Platz</sub></td>
    <td align="center" width="33%"><img src="booklets/images/mob-ams-h2c.jpg" alt="AMS live: welche Rolle steckt wo und wie viel ist noch drauf" width="240"><br><sub><b>AMS live:</b> was steckt wo, wie viel ist noch drauf</sub></td>
    <td align="center" width="33%"><img src="booklets/images/mob-printer-h2c.jpg" alt="Drucker live: Fortschritt, Düsen, Temperaturen" width="240"><br><sub><b>Drucker live:</b> Fortschritt, Düsen, Temperaturen</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="booklets/images/mob-queue.jpg" alt="Warteschlange mit Druckerempfehlung" width="240"><br><sub><b>Warteschlange:</b> was als Nächstes passt</sub></td>
    <td align="center"><img src="booklets/images/mob-purchases.jpg" alt="Einkaufszettel mit Preisprüfung" width="240"><br><sub><b>Einkauf:</b> Preise im Blick, günstig nachkaufen</sub></td>
    <td align="center"><img src="booklets/images/tg-one.jpg" alt="Benachrichtigung aufs Handy nach dem Druck" width="240"><br><sub><b>Aufs Handy:</b> fertig, gebucht, bewerten</sub></td>
  </tr>
</table>

<sub>Bildschirmfotos mit Beispieldaten.</sub>

**Loslegen:** Hol dir die passende Datei unter **[Releases](../../releases)**: `Layerholm-Setup.exe` für Windows, `layerholm.tar.gz` für Proxmox, Raspberry Pi, Debian/Ubuntu und Docker/NAS (für Proxmox dazu `proxmox-install.sh`), `layerholm-ha-addon.tar.gz` für Home Assistant. Der Raspberry Pi nutzt `layerholm.tar.gz` (mit `install.sh`) oder Docker. Eine eigene Datei für den Pi gibt es nicht.

## Was die App kann (Auswahl)

- **Lager:** Rollen mit Rest, Farbe, Lagerort (mit Vorlage, eigener Reihenfolge und eigenen Arten), Foto, QR-Deckel und Fach-Etiketten (3MF zum Drucken), NFC, Inventur, Leerspulen. Auch Proben bis 50 g: Die App fragt beim Anbrechen oder Einlegen, ob du die Probe auf eine leere Spule gewickelt hast. Ein Farbmischer schlägt Mischungen aus deinen Rollen vor.
- **Fertige Teile** (ab Werk aus): Bestand an Produkten auf Vorrat mit Farben, Teilen, Reservierungen, Mindestbestand und Kosten je Stück
- **Wartet auf dich:** eine Liste mit allem, was gerade etwas von dir braucht
- **Drucker & AMS live:** Belegung, Fortschritt, Kamerabild. Die AMS-Ansicht zeigt die Einheiten nach Düse sortiert, mit und ohne Filamentweiche. Die App erkennt Drucke selbst und bucht sie. Vor dem Start fragt sie nach der Druckplatte, wenn die Datei einen Plattentyp nennt, und je Drucker führst du einen Notizzettel. Du kannst Drucker sperren, Hinweise bei einem Fortschritt setzen, Drucke mit Sternen bewerten und dir den Stand im Tab-Titel, auf einer Wandanzeige oder mit einer WLED-Lampe zeigen lassen.
- **Rund um den Drucker** (alles ab Werk aus): Sensoren aus Home Assistant am Drucker, Bambu nach neuer IP wiederfinden, Spülung und Wischturm auswerten. Alle drei sind mit echten Geräten ungeprüft. Ein Aufkleber für den Drucker öffnet seine Seite (NFC dafür ungeprüft).
- **Steckdosen:** Shelly, Tasmota, FRITZ!DECT und Steckdosen aus Home Assistant schalten, auch ohne Strommessung
- **Kosten:** Filament, Strom (Mess-Steckdosen, PV, auf Wunsch Preis nach Uhrzeit oder aus Home Assistant, mit einem echten Preis-Sensor ungeprüft) und Verschleiß, je Druck, je Projekt, je Drucker. Dazu Jahresrückblick und Kalkulation mit Stückpreis und Angebotstext.
- **Einkauf:** Einkaufszettel, Preisprüfung, Preis pro kg, Vergleich von Sets und einzelnen Rollen, Lieferzeit je Sorte und Händler, Bestellmails einlesen, Ware einbuchen
- **Wartung:** fällig nach Druckstunden, kg, Drucken oder Tagen. Druckermeldungen machen Aufgaben fällig.
- **Rund um Projekte** (ab Werk aus): Auftragszettel je Projekt zum Abhaken mit A4-Ausdruck, An Abholung erinnern, Lizenz-Hinweis beim Verkaufen (keine Rechtsberatung)
- **Warteschlange:** geslicte Dateien, Priorität und Reihenfolge, Zeitplan, Warnung wenn die Rolle nicht reicht, im Slicer öffnen oder direkt an Klipper, OctoPrint und PrusaLink senden. Ab Werk aus: nach einem Druck den nächsten passenden Eintrag vorschlagen, fehlende Teile nachdrucken und eine Zeitleiste je Drucker (mit echten Druckern ungeprüft). Optional warnt die App, wenn viele Drucker gleichzeitig aufheizen (ab Werk aus, noch nicht an echten Druckern geprüft).
- **Modell-Bibliothek:** eigene STL/3MF mit Vorschau und 3D-Ansicht
- **Anbindungen:** Benachrichtigungen (ntfy, Telegram, auf Wunsch zusätzlich E-Mail), Home Assistant (MQTT), Spoolman-kompatible Schnittstelle, Import aus Excel/CSV (Rollen, Kosten, Drucker, Druck-Historie, mit Vorlagen), aus Spoolman und aus Bambuddy, mit Vorschau und Rücknahme, HueForge (TD-Werte). Für eigene Skripte gibt es API-Schlüssel (sie beginnen mit `lh_`, ältere mit `ds_` gelten weiter), Webhooks, eine KI-Schnittstelle (MCP) und Messwerte für Prometheus, alles ab Werk aus. Zeigt dein Mailserver ein eigenes Zertifikat (etwa ein NAS), heftest du nach Rückfrage genau dieses Zertifikat an.
- **Live-Steuerung** (optional, ab Werk aus): Pause, Fortsetzen und Abbrechen für Bambu Lab, Klipper, OctoPrint und PrusaLink, dazu Düse und Bett heizen (nicht bei PrusaLink). Mit der Live-Steuerung kann die App auch eine Datei an Bambu senden und starten (eigener Schalter, ab Werk aus, auf eigene Gefahr). Datei senden, Pause und das Einstellen eines AMS-Fachs sind an keinem echten Drucker erprobt.
- **Lager-Werkzeuge:** Sammelaktionen mit Rückgängig, Restlänge in Metern, Reste, Farbsuche, Sorten vergleichen, Preisentwicklung, Rollen verleihen, Charge, Material-Ratgeber, Etikett-Foto per KI, Leerspulen verkaufen oder entsorgen
- **Auswertung:** Kacheln unter *Startübersicht*, die du selbst wählst, wählbare Diagrammart, Monatsrückblick als Karten, Abzeichen für Meilensteine
- **Druckstatistik** (unter Auswertung): Blick auf 6 Monate, Galerie, Verlauf und Druckprofil je Modell, Drucker im Vergleich, Zeitraffer, QR-Etikett fürs fertige Teil, Stückliste und Liefertermin je Projekt
- **Verkauf** (optional, erst im Testmodus ausprobierbar): Tafel, Kunden, Angebot (auf Wunsch mit Produktfotos, Verkaufskanal und Verpackung) und Rechnung als PDF, Verbrauch je Person, Einnahmen und Ausgaben als CSV. Gäste und Kunden, die Wünsche stellen, kommen über den Gast-Zugang (siehe unten).
- **Komfort & Sicherheit:** wöchentlich geprüfte Sicherung, Monatsbericht, Export als Excel/CSV-ZIP, eigene Startseite, Werkstatt-Tablet, schmales Fenster neben dem Slicer (ab Werk aus), Tour durch die App, Fehler melden von jeder Seite, Offline lesen und Buchungen vormerken, Daten übernehmen (Schritt für Schritt), Telegram-Gruppe, Druckdatei per Telegram, Sendungsverfolgung, Notfall-Knopf und Rauchmelder über Home Assistant, Beispieldaten zum Ausprobieren, Maßstab-Rechner, Hinweisfenster bei neuen Versionen (ab Werk an, abschaltbar), unter Linux, Proxmox und Windows auf Wunsch Update auf Klick (ab Werk aus)
- **Weitere Drucker:** Creality K1/K2 ohne Root, Raise3D Pro2, Elegoo Centauri Carbon und Flashforge Adventurer 5M/AD5X (alle nur lesen, ab Werk aus) sowie der Snapmaker U1 über Klipper. Diese Wege hat noch niemand an echten Geräten geprüft. Über Klipper ist der K2 teilweise geprüft. MMU (Happy Hare), Toolchanger und Creality CFS verwaltet die App wie eine Mehrfarb-Einheit.
- **Anycubic wird nicht unterstützt:** Mit der Original-Firmware ist die lokale Schnittstelle verschlüsselt und nur für die Programme von Anycubic gedacht. Layerholm umgeht das nicht. Lager, Kosten und Projekte kannst du trotzdem nutzen und Drucke von Hand eintragen.
- **Benutzer und Rollen:** *Admin* darf alles. *Werkstatt* arbeitet mit Lager, Drucken und Einkauf. Einstellungen, Benutzer, Sicherungen und Gäste bleiben dem Admin. *Nur ansehen* liest Lager, Drucker und Drucke und sieht keine Kunden- und Geschäftsdaten. Ein Admin kann je Konto unter **Rechte je Bereich** einzelne Bereiche erlauben oder sperren. Zusätzlich zum Passwort kannst du dich mit einem Passkey anmelden (Fingerabdruck, Gesicht oder PIN; nur über HTTPS oder localhost, mit echten Geräten noch nicht erprobt).

Eine **Waage zum Selbstbauen** (ESP32, Wägezelle, NFC) mit Firmware, Bauanleitung, Lötplan und Druckteilen findest du im Ordner [scale/](scale/README.md). In der App steht sie unter *Mehr › Waage selbst bauen* (bei „Selten gebraucht“). Wiegen ohne Chip geht ab Firmware 2.8 und läuft so an der Waage des Entwicklers.

## Installation

Layerholm läuft auf jedem Rechner in deinem Heimnetz, der immer an ist:

| Du hast … | So geht's |
|---|---|
| Proxmox | In der Shell des Knotens `bash proxmox-install.sh` (legt den Container an). Alternativ legst du einen Debian-Container (LXC) selbst an, kopierst das Paket hinein und startest `bash layerholm/install.sh`. |
| Raspberry Pi (Raspberry Pi OS 64 Bit), Debian, Ubuntu | `sudo bash layerholm/install.sh`, oder Docker wie beim NAS (das Abbild gibt es auch für ARM 64 Bit) |
| NAS (Synology, QNAP, Unraid, TrueNAS), Docker, Podman | [`layerholm/docker-compose.yml`](layerholm/docker-compose.yml) als Projekt starten (Synology: *Container Manager › Projekt*) oder im Ordner `layerholm` `docker compose pull` und `docker compose up -d` ausführen (fertiges Abbild), siehe Abschnitt Docker |
| Home Assistant OS | Als App (früher Add-on) über die Repository-Adresse `https://github.com/layerholm/layerholm` (*Einstellungen › Apps › App installieren › ⋮ › Repositories*, in älteren Fassungen *Einstellungen › Add-ons › Add-on-Store*; kürzer: [In Home Assistant hinzufügen](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Flayerholm%2Flayerholm), an keinem echten Gerät geprüft; Home Assistant holt das fertige Abbild; geprüft in einer Testinstallation) oder aus `layerholm-ha-addon.tar.gz` (Ordner `layerholm` nach `/addons/local`, baut auf dem Gerät). |
| Windows | `Layerholm-Setup.exe`: läuft als Dienst mit dem PC, Node.js ist dabei |

Danach erreichst du die App unter `http://<Name>.local:3000` oder `http://<IP>:3000`. Beim ersten Öffnen fragt sie nach dem
Einrichtungscode. Er steht am Ende der Installation, das Windows-Setup trägt ihn selbst ein, bei Docker im Protokoll (`docker compose logs layerholm`) und im Add-on im Reiter *Protokoll*. Einen Webserver davor (Adresse
ohne `:3000`, mit HTTPS) richtet `install.sh` nur auf Wunsch ein: `WITH_PROXY=1` installiert Caddy. Einen vorhandenen
Reverse-Proxy auf einem anderen Gerät (Nginx Proxy Manager, Traefik, NAS) kannst du genauso nutzen. Trag seine Adresse dann
unter *Einstellungen › Konto & Benutzer › Zugriff von außen* ein. **Docker:** Gib Port 3000 nie direkt ins Internet frei.
Hinter dem Docker-Portproxy kommen alle Zugriffe von der Gateway-Adresse, und die App erkennt „von außen“ dann nicht.
Von unterwegs erreichst du Layerholm unter Docker und im Home-Assistant-Add-on nur per VPN.

**Update:** Deine Daten bleiben erhalten. Bei `install.sh` entpackst du das neue Paket und führst `install.sh` erneut aus.
Bei Docker holst du mit `docker compose pull` das neue Abbild und startest mit `docker compose up -d`. Wer selbst baut, entpackt das Paket und startet `docker compose up -d --build`. Bei Home Assistant tippst du auf der Add-on-Seite auf *Aktualisieren*. Aus dem Paket installiert, ersetzt du vorher den Ordner und wählst *Nach Updates suchen*. Unter Windows startest du das neue `Layerholm-Setup.exe`.

**Zurück zur vorigen Fassung:** Linux und Proxmox: `bash layerholm/install.sh --rollback` holt die vorige Fassung zurück, deine Daten bleiben. Verlangt das Skript `--yes`, geht auch der Datenstand zurück. Dann geht verloren, was du seit dem Update eingetragen hast. Windows: Startmenü, *Layerholm Vorige Fassung wiederherstellen*. Docker und Home Assistant: siehe `layerholm/INSTALLATION.md`, Abschnitte „Zurück zur vorigen Fassung“.

### Docker

Die Datei [`layerholm/docker-compose.yml`](layerholm/docker-compose.yml) kennt zwei Wege. Beide laufen mit `docker compose` (v2) und mit `docker-compose` (v1).

**Weg 1: fertiges Abbild ziehen.** Bei jedem Release baut GitHub das Abbild `ghcr.io/layerholm/layerholm` für Intel/AMD und ARM 64 Bit. Du brauchst nur die `docker-compose.yml` und den Datenordner `data` daneben (Docker legt ihn an).

```
docker compose pull
docker compose up -d
```

Der Standard ist `ghcr.io/layerholm/layerholm:latest`. Willst du eine feste Fassung, schreibst du in der Compose-Datei hinter den Namen statt `latest` die Versionsnummer, zum Beispiel `:2026.12.29`.

Das Abbild enthält Pakete unter GPL (`clamav`, `samba-client`, `ffmpeg`, `wget`, BusyBox). Welche Pakete es sind, unter welcher Lizenz und woher der Quelltext kommt, steht im Abbild in `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`: `docker run --rm --entrypoint cat ghcr.io/layerholm/layerholm /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`. Dort steht auch das Angebot, den Quelltext auf Anfrage zu liefern (Issue auf GitHub).

**Weg 2: selbst bauen.** Beim ersten Start baut Docker das Abbild aus dem Quellordner. Das dauert einige Minuten.

```
git clone https://github.com/layerholm/layerholm.git layerholm-quelle
cd layerholm-quelle/layerholm
docker compose up -d --build
```

Aus dem Paket entpackst du `layerholm.tar.gz` und startest im entpackten Ordner `layerholm` mit `docker compose up -d --build`. Der Ordner sieht im Klon und im Paket gleich aus (Programm, `Dockerfile`, `docker-compose.yml` und der Gast-Zugang in `gateway/`). Nur die Waage-Dateien (`scale/`) bringt ein Bau aus dem Klon nicht mit. Der Bau legt das Abbild unter dem Namen `ghcr.io/layerholm/layerholm:latest` ab und ersetzt damit ein geholtes. Ohne Compose baust du mit `docker build -t layerholm .` im selben Ordner. Danach öffnest du `http://<IP des Geräts>:3000`.

**Geprüft:** Das fertige Abbild aus ghcr.io startete auf Debian 12 (Intel/AMD). Der Bau aus dem Quellordner mit `docker compose up -d --build` lief dort mit Compose v2. **Nicht geprüft:** ARM und NAS, weder mit dem fertigen Abbild noch mit dem eigenen Bau.

**Datenordner:** Der Pfad im Container heißt immer `/data`. Den Ordner auf dem Host wählst du frei, die Compose-Datei nimmt `./data`. Hast du schon einen Ordner `daten`, behalte ihn: Trage in der neuen `docker-compose.yml` die Zeile `./daten:/data` ein (statt `./data:/data`). Du musst nichts umbenennen. Hängst du nichts nach `/data` ein, gehen deine Daten beim Neuanlegen des Containers verloren. Layerholm warnt dann im Startprotokoll und unter *Einstellungen › Speicherplatz*. Abschalten kannst du die Warnung mit `DATA_FOLDER_WARNING=0`.

**Unraid** (nicht auf echtem Unraid geprüft): Am einfachsten geht das Plugin *Compose Manager*. Ohne Plugin holst du das Abbild einmal in der Unraid-Konsole mit `docker compose pull` im Ordner `layerholm` (oder baust es mit `docker compose build`). Dann legst du unter *Docker › Container hinzufügen* von Hand einen Container an. Repository: `ghcr.io/layerholm/layerholm:latest`. Port: Host 3000 auf Container 3000. Pfad: Container `/data` auf Host `/mnt/user/appdata/layerholm`. Nimm nicht `/daten`, die App schreibt nach `/data`. Statt von Hand kannst du die mitgelieferte Vorlage `unraid-template.xml` nutzen ([Einrichtung](layerholm/public/einrichtung.pdf), Kapitel 5).

**Synology** (nicht auf echtem Gerät geprüft): Kopiere den Ordner `layerholm` aus dem Paket nach `/volume1/docker/layerholm`. Der Unterordner `data` muss darin liegen (ist im Paket dabei). Hast du schon einen Ordner `daten`, trage in der `docker-compose.yml` `./daten:/data` ein. Öffne den *Container Manager*, wähle *Projekt › Erstellen*, gib den Ordner als Pfad an und nimm die vorhandene `docker-compose.yml`. Stelle `PUID` und `PGID` auf deinen Benutzer (meist 1026 und 100).

**HTTPS am Handy:** Anmelden kannst du dich auch ohne HTTPS. Layerholm als eigene App auf dem Startbildschirm, Offline lesen, NFC in der App und das Kamera-Livebild gehen am Handy nur über HTTPS. Von außerhalb deines Heimnetzes lässt Layerholm dich ohne HTTPS nicht herein. Die Anleitung steht im Heft *Installation und Einrichtung*, Kapitel 12.

**Entfernen** (Linux und Proxmox): `bash layerholm/install.sh --remove --keep-data` löscht Dienste, Programm, Freigabe und Caddyfile, die Daten bleiben. `bash layerholm/install.sh --remove` löscht zusätzlich alle Daten (fragt vorher nach).

**Entfernen** (Windows): *Einstellungen › Apps › Layerholm › Deinstallieren*. Zwei Ordner bleiben liegen: der Datenordner (`C:\ProgramData\Layerholm`) und, wenn du den Gast-Zugang eingerichtet hattest, `C:\ProgramData\Layerholm-Gateway` mit den Daten deiner Gäste. Wenn du alles entfernen willst, lösche beide danach von Hand. Für `Layerholm-Gateway` brauchst du Administratorrechte: PowerShell als Administrator öffnen und `Remove-Item -Recurse -Force 'C:\ProgramData\Layerholm-Gateway'` eingeben. Die Gästedaten sind dann endgültig weg.

**Umziehen** auf eine andere Installation: *Einstellungen › Datensicherung & Export › Umziehen*.

Pakete baust du mit `node tools/build-packages.mjs`.
Die ersten Schritte stehen im [Schnellstart (PDF)](layerholm/public/schnellstart.pdf),
Systemanforderungen und Einzelheiten in der [Einrichtung (PDF)](layerholm/public/einrichtung.pdf),
die Bedienung im [Handbuch (PDF)](layerholm/public/handbuch.pdf).

## Technik

| Bereich | Eingesetzt |
|---|---|
| Server | **Node.js 24**, JavaScript als ES-Module, **ohne zusätzliche npm-Pakete** |
| Datenbank | **SQLite** über das eingebaute `node:sqlite` (eine Datei `layerholm.db`) |
| Oberfläche | HTML, CSS und JavaScript ohne Framework, als installierbare Web-App (**PWA**, Service Worker, offline lesbar). Die Typprüfung läuft über JSDoc mit TypeScript, nur beim Entwickeln. |
| Druckeranbindung | Bambu Lab LAN (**MQTT über TLS**, FTPS für Dateien), Klipper (**Moonraker-API**), **OctoPrint-API**, **PrusaLink-API**, Creality K1/K2 (WebSocket, Testphase), Raise3D, Elegoo und Flashforge (nur lesen, Beta) |
| Bestellmails | **Python 3** (Parser für bekannte Shops, sonst eine lokale KI über **Ollama**, eine OpenAI-kompatible Schnittstelle oder Claude, optional) |
| Belege | eigene PDF-Erzeugung, E-Rechnung als **XRechnung (UBL)** und **ZUGFeRD (CII)** nach EN 16931 (36 erfundene Belege am 26.12.2026 mit dem amtlichen Prüfprogramm der KoSIT geprüft, alle angenommen) |
| Anbindungen | Home Assistant (MQTT), ntfy, Telegram-Bot, E-Mail (SMTP), Spoolman-kompatible Schnittstelle, Mess-Steckdosen (Shelly, Tasmota, FRITZ!DECT) |
| Betrieb | Linux-Container (Proxmox-LXC, Debian/Ubuntu, Raspberry Pi), **Docker**, Home-Assistant-Add-on, Windows-Dienst mit **Inno-Setup**-Installer. Nächtliche Sicherung, optional aufs NAS (SMB). |
| Fremder Code | nur **jsQR** (QR-Codes aus Fotos lesen, Apache 2.0) im Programm, dazu Node.js und WinSW im Windows-Paket. Einzelheiten in [THIRD-PARTY.md](docs/legal/THIRD-PARTY.md) |

## Gast-Zugang (optional, ab Werk aus)

Der Gast-Zugang ist ein zweites, kleines Programm im Ordner `layerholm/gateway/`. Es hat eigene Ports und eine eigene Datenbank (`gateway.db`) und läuft
unabhängig von der App. Der Windows-Dienst heißt noch „Layerholm Gast-Pforte“. Gäste melden sich dort mit Einladungslink, Konto und Passwort an, stellen Druckwünsche und schreiben Nachrichten,
ohne an die App selbst zu kommen. Ihre Anmeldeadresse endet auf `/guest`, alte Links mit `/gast` gehen weiter. Gäste gibt es nur über den Gast-Zugang. Die Benutzerverwaltung der App kennt nur Admin, Werkstatt und
Nur ansehen. Du kannst den Gast-Zugang auch nur intern betreiben. Die App fragt ihn alle 20 Sekunden ab. Der Gast-Zugang baut nie selbst eine Verbindung zur App auf (sein Server-Code enthält kein `fetch`).

**Ab Werk aus, und zwar doppelt** (die Variablen hießen früher `PFORTE_*`; die alten Namen gelten weiter, siehe `layerholm/LEGACY-NAMES.md`): Der Gast-Zugang startet nur mit `GATEWAY_ENABLED=1`. Die App verbindet sich nur, wenn du die Funktion
*Gast-Zugang* unter *Einstellungen › Funktionen* einschaltest **und** `GATEWAY_URL` und `GATEWAY_KEY_FILE` gesetzt sind. Die Installer
tragen beides ein. Ohne verbundenen Gast-Zugang zeigt die App keine Einladung. Sie erklärt dir auf der Seite *Gäste*, wie du den Gast-Zugang einschaltest.

**Was der Gast-Zugang kann:**

- **Gäste:** Einladung mit fester Anmeldeadresse (der Einladungslink gilt einmal, der Text nennt zusätzlich die Adresse zum Wiederanmelden), Konto, Anmeldung mit optionalem Zwei-Faktor-Code, Wünsche und Nachrichten, Dateien mit Virenscan, Abholung mit Termin und Foto, Fragenkatalog.
- **Zugang von außen** (*Mehr › Gäste*): aus (Vorgabe), an mit Zwei-Faktor oder an mit sicherem Passwort (ohne Zwei-Faktor). Eine schärfere Regel beendet Außen-Sitzungen, die sie nicht erfüllen. Lockern fragt nach.
- **Löschen:** Der Gast löscht sein Konto selbst, oder du löschst es. Die App entfernt dann alles: Konto, Wünsche samt Nachrichten, Dateien, Fotos und offene Einträge in der Warteschlange. Selbstlöschungen führt sie höchstens 3 je Stunde aus, weitere warten in einer Schlange, alles steht im Protokoll. Deine Historie (Projekte, Drucke, Kosten, Rollenverbrauch) bleibt, ohne den Namen des Gasts.
- **Fristen:** Der Gast-Zugang hält Anmeldeadressen höchstens 7 Tage. Das Protokoll der App kürzt sie.
- **Gäste sind auch Kunden:** Der Schalter unter *Einstellungen › Drucken für andere* (ab Werk aus) schaltet Impressum und Datenschutzerklärung im Gast-Zugang frei. Die Beispieltexte in der App sind keine Rechtsberatung.
- **Notfall:** Der Knopf *Gast-Zugang sperren* (*Mehr › Gäste*, unter *Notfall: Datenpanne*, nur Admin) beendet alle Sitzungen, macht offene Einladungen ungültig und schließt den Gast-Zugang auch im Heimnetz. Sicherheitsmeldungen (Anmeldebremsen, Virenfund, auffällige Abrufe, geänderte Programmdateien) kommen auf Wunsch zusätzlich per E-Mail.
- **Betrieb:** Sicherung und Neuaufbau, Auskunft über beide Teile, Alarm bei Ausfall, Pakete für Linux, Docker, Home-Assistant-Add-on und Windows.

**Verantwortung:** Wer den Gast-Zugang betreibt, ist dafür verantwortlich, der Autor nicht. Du verantwortest die Daten deiner Gäste, Impressum und
Datenschutzerklärung (wenn Gäste auch Kunden sind) sowie Proxy, DynDNS-Dienst und Zertifikat. Details stehen in [DISCLAIMER.md](docs/legal/DISCLAIMER.md).

**Geprüft:** Der Windows-Dienst auf Windows 11 (Neuinstallation, Update, Rückweg, Verschlüsselung, Deinstallation), `install.sh` auf frischem Debian 12 samt Update und Zurückrollen,
Docker auf Debian 12 mit Compose v2 (Release-Paket und Klon, Update, Rückweg, Verschlüsselung), das Home-Assistant-Add-on in einer Test-VM (Neuinstallation, Update, Rückweg),
der Virenscan mit dem Testvirus EICAR (der Gast-Zugang lehnt ihn ab) und der Betrieb hinter Caddy im Internet beim Autor liefen an echten Systemen. Dort haben echte Gäste den Gast-Zugang aus dem Internet benutzt.

**Ungeprüft:** ARM und NAS (Synology, QNAP, Unraid, TrueNAS), Ubuntu und der Raspberry Pi. Fotos und Dateien haben echte Gäste noch nicht angehängt. Notfall-Sperre und Sicherheitsmeldungen liefen nie mit echten Gästen.
An echten Geräten ungeprüft sind außerdem Bluetooth-Scanner, Scannen mit der Android-Kamera, eigene Filamenttrockner an einer Steckdose, der Notfall-Knopf „Alle Drucker aus“, das Einschalten über den Knopf *Drucker einschalten* (das Ausschalten lief an einem Bambu Lab H2C, andere Drucker nicht) und das automatische Ausschalten nach Leerlauf.
Andere Proxys als Caddy hat niemand ausprobiert. Das Home-Assistant-Add-on lief nur in einer Test-VM, nicht an einer echten Installation. Alles Übrige lief gegen Attrappen und Testprozesse. Lade zuerst nur Testgäste ein.

**Einrichtung (Linux):** Du brauchst Node.js 24 oder neuer, weil der Gast-Zugang mit dem Rechtesystem `--permission` läuft. `install.sh` legt Benutzer,
Ordner, Schlüssel und Dienst an (`WITH_GATEWAY=1 bash install.sh` schaltet den Gast-Zugang gleich ein). Alle Installationsarten beschreibt
[layerholm/OPERATION.md](layerholm/OPERATION.md) im Kapitel „Gast-Zugang“. `GATEWAY_URL` ist immer eine `https://`-Adresse. Nur auf demselben
Gerät geht `http://127.0.0.1:3101`. Die Anleitung für HTTPS, Proxy und Zertifikate steht in [layerholm/gateway/HTTPS-GUIDE.md](layerholm/gateway/HTTPS-GUIDE.md).

**Arbeitsspeicher:** Der Gast-Zugang selbst ist klein. Mit ClamAV (Sofortscan) rechnest du mit rund 1 GB im Ruhezustand und kurz mit bis zu 2 GB beim Nachladen der
Signaturen. Docker und das Home-Assistant-Add-on starten kein clamd. Dort prüft nur die App die Dateien. Ist ein clamd eingetragen, lehnt der Gast-Zugang ab Werk Dateien ab, die er nicht prüfen kann.

**Sicherheit:** Gib Port 3101 (nur für die App) nie nach außen frei. Port 3100 (Gäste) machst du nur über einen Reverse-Proxy mit HTTPS
erreichbar, mit `GATEWAY_PROXY=1` und `GATEWAY_COOKIE_SECURE=1`. Der Gast-Zugang lehnt Anfragen von außen ohne HTTPS selbst ab (403).
Er erkennt einen Proxy nur, wenn er auf demselben Gerät läuft. Steht der Proxy auf einem anderen Gerät (NAS, Nginx Proxy Manager,
Docker-Netz), trägst du seine Adresse in `GATEWAY_PROXY_ADDRESSES` ein, sonst bekommen alle Gäste von außen 403. Der Proxy muss außerdem
die Adresse des Gasts in `X-Forwarded-For` eintragen. Reicht er die Kopfzeile eines Gasts unverändert weiter, kann der sich von außen
als Heimnetz ausgeben. Bei Caddy sicherst du das mit `header_up X-Forwarded-For {remote_host}` im Block (siehe
[layerholm/gateway/HTTPS-GUIDE.md](layerholm/gateway/HTTPS-GUIDE.md)).
Unter Docker und im Add-on zählt jeder Gast ab Werk als „außen“. Als „innen“ gelten nur Netze aus `GATEWAY_INNER_NETWORKS`. Mehr dazu in
[SECURITY.md](SECURITY.md). Aufbau und alle Variablen beschreibt [docs/architecture.md §5.11](docs/architecture.md#511-guest-gateway-gateway).

## Mitentwickeln

Das Inhaltsverzeichnis [CONTRIBUTING.md](CONTRIBUTING.md) führt dich in `docs/`. Dort steht, wie du lokal startest, wie der Code aufgebaut ist und welche Prüfwerkzeuge, Tests (`node tests/all.mjs`),
Code-Regeln und Checklisten es für typische Änderungen gibt.

## Lizenz

Layerholm ist Open Source unter der [AGPL-3.0](LICENSE) mit Zusatzbedingungen nach § 7 ([NOTICE](NOTICE)). Hier die Kurzfassung (verbindlich ist der Lizenztext):

- ✅ **Nutzen** darfst du Layerholm kostenlos: privat, im Verein, in der Schule und im **Gewerbe**. Die Autoren stellen es privat und ohne Geschäftstätigkeit bereit. Wer es gewerblich nutzt, handelt auf eigenes Risiko und verantwortet Rechnungen, Steuern, Datenschutz und verkaufte Teile selbst (kein Rechtsrat, Einzelheiten in [DISCLAIMER.md](docs/legal/DISCLAIMER.md)).
- ✅ Du darfst es ändern, anpassen und weitergeben. Verkaufen ist erlaubt, unter denselben Bedingungen.
- ⚠️ Gibst du eine geänderte Fassung weiter oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten.
- ✅ Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht.
- ⚠️ **Ohne Gewähr:** Die Software wird bereitgestellt, wie sie ist. Lass 3D-Drucker nie unbeaufsichtigt laufen.

Layerholm ist damit **Open Source** nach der Definition der OSI. Fassungen bis einschließlich v2026.12.29 bleiben unter der MIT-Lizenz.

## Haftungsausschluss und Sicherheit

> **Privates Hobbyprojekt, ohne Gewähr.** Die Autoren betreiben Layerholm als private Hobbyarbeit, ohne Support-Zusage und ohne Spendenaufruf. Die Nutzung ist nicht beschränkt (Lizenz: AGPL-3.0).
> Die ausführlichen Hinweise stehen in **[DISCLAIMER.md](docs/legal/DISCLAIMER.md)**: Lass Drucker nie unbeaufsichtigt laufen,
> prüfe Rechnungen und Steuern selbst und melde Sicherheitslücken vertraulich ([SECURITY.md](SECURITY.md)).

- **Alles, was Drucker steuert, ist ab Werk aus:** Live-Steuerung, Datei senden und starten, AMS-Fach einstellen, Notfall-Knopf,
  Rauchmelder-Anbindung. Beim Einschalten fragt die App nach und warnt. Jeder Befehl braucht eine Bestätigung, hält die
  Temperaturgrenzen ein (Düse höchstens 320 °C, Bett höchstens 120 °C) und steht im Protokoll. Die Schutzfunktionen der
  Drucker-Firmware bleiben unberührt. Die Steckdosen-Funktionen ersetzen keinen Rauchmelder.
- Layerholm ist **kein zertifiziertes Buchhaltungsprogramm** und keine Steuerberatung. Du verantwortest § 14 UStG, Kleinunternehmerregelung,
  E-Rechnungspflicht und GoBD. Exportiere und sichere deine Daten regelmäßig.
- Die Autoren stellen Layerholm **ohne jede Gewähr** bereit (siehe [LICENSE](LICENSE)). Du nutzt es auf eigene Verantwortung.
- Die App kann Drucke an Drucker schicken und starten sowie Steckdosen schalten (beides ab Werk aus). Lass **3D-Drucker nie
  unbeaufsichtigt laufen** und prüfe vor jedem Start, dass das Druckbett frei ist. Wie weit die Autoren haften, steht im Absatz „Für Nutzer in Deutschland gilt“ weiter unten.
- Angaben zu Kosten, Restmengen, Wartung und Preisen sind Schätzungen und können falsch sein.
- **Rechnungen, Mahnungen und Steuerliches:** Layerholm unterstützt dich bei Angeboten, Rechnungen, E-Rechnungen und
  Mahnungen. Eine Steuer- oder Rechtsberatung ersetzt es nicht. Prüfe Belege, Steuersätze und Fristen selbst oder mit
  deiner Steuerberaterin bzw. deinem Steuerberater.
- **Für Nutzer in Deutschland gilt:** Die Autoren stellen Layerholm unentgeltlich bereit und haften nur für Vorsatz und
  grobe Fahrlässigkeit sowie für arglistig verschwiegene Mängel. Die Haftung für Schäden aus der Verletzung von Leben,
  Körper oder Gesundheit und nach dem zwingenden Produkthaftungsrecht bleibt unberührt.
- Zugangsdaten (Drucker-Zugangscodes, Tokens, Passwörter) bleiben auf deinem Server und gehen an niemanden.

## Datenschutz

Layerholm läuft in deinem Netz und sendet keine Nutzungsdaten an die Autoren. Eine neue Installation baut von selbst nur eine Verbindung auf:
die Suche nach neuen Versionen bei GitHub. Sie ist ab Werk an, du kannst sie abschalten, und sie beginnt nach dem Einrichtungsassistenten, spätestens nach 24 Stunden.
GitHub sieht die Adresse deines Servers und dass Layerholm fragt. Alles andere kommt erst, wenn du es nutzt. Die Texte der Bambu-Druckermeldungen
holt die App, sobald du einen Bambu-Drucker angelegt hast, die Filament-Datenbank, sobald du Rollen anlegst oder darin suchst. Beide frischt sie danach im Hintergrund auf.
Ebenso nur bei Nutzung: Spulen-Tag-Datenbank (TigerTag), Preisprüfung bei Shops, Benachrichtigungen (ntfy, Telegram, E-Mail, Webhooks), Shelly Cloud
und die Virensignaturen von ClamAV (Linux: ab dem Einschalten des Gast-Zugangs, Docker und Add-on: bei eingeschalteten Druckwünschen).
„Fehler melden“ sendet nichts: Die App zeigt dir einen fertigen Text, den du selbst in ein Issue auf GitHub einfügst oder per E-Mail sendest. Bilder bleiben in deinem Browser, du speicherst oder teilst sie selbst. Issues sind öffentlich.
Dazu kommt optional eine Cloud-KI, nur wenn du sie einrichtest. Die App entfernt vorher persönliche Angaben aus Bestellmails und
Kaufbelegen. Bei Kaufbelegen kannst du das abstellen: Setz im Kaufbeleg unter *Automatisch auslesen* den Haken „Belege ungeschwärzt an die Cloud-KI schicken“.

**Meldungen per E-Mail** gehen an mich, Dennis vom Layerholm Support: layerholm@gmail.com. Schickst du mir eine Meldung, bekomme ich deine Mailadresse, deinen Text und deine Anhänge.
Ich nutze sie nur, um den Fehler zu beheben und dir zu antworten. Mein Postfach liegt bei Google (Gmail). Beim Lesen und Auswerten hilft mir die KI Claude von Anthropic,
sie verarbeitet dafür den Inhalt der Mail. Sonst gebe ich nichts weiter und veröffentliche nichts daraus, ohne dich zu fragen. Ich lösche die Mail, sobald die Sache erledigt ist,
spätestens nach sechs Monaten. Auf Wunsch lösche ich sie sofort und sage dir, was ich gespeichert habe.
Gmail entfernt gelöschte Mails spätestens nach 30 Tagen aus dem Papierkorb.

## Fremde Inhalte und Marken

Siehe [THIRD-PARTY.md](docs/legal/THIRD-PARTY.md) und das Lizenz-Inventar [LICENSES.md](docs/legal/LICENSES.md). Alle genannten Hersteller- und Produktnamen sind Marken ihrer Inhaber.
Layerholm ist ein unabhängiges Projekt ohne Verbindung zu diesen Herstellern.
