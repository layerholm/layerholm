# Layerholm – Betrieb

Was hier steht: die Technik für alle, die Layerholm betreiben. Sonderfälle je Installationsweg, Schalter, Netzwerk und HTTPS, Updates auf Klick, Einzelheiten zum Rückweg, den Gast-Zugang und Schnittstellen. Was woanders steht: Installieren, Aktualisieren, Zurückgehen und Entfernen in [INSTALLATION.md](INSTALLATION.md), die Bedienung im Handbuch (Hefte unter `booklets/` und in der Hilfe der App), alte Namen in [LEGACY-NAMES.md](LEGACY-NAMES.md).

Die Erweiterungen von Home Assistant heißen seit Version 2026.2 Apps (früher Add-ons). Hier steht weiter „Add-on“.

## Was Layerholm braucht und was install.sh einrichtet

Das gilt für Linux und Proxmox. Layerholm läuft dort in einem eigenen Debian-Container (LXC, so heißen die Container von Proxmox; Debian ist eine Linux-Variante). Es braucht etwa 150 bis 350 MB RAM (Arbeitsspeicher).

`install.sh` richtet alles Nötige selbst ein:

- Node.js 24 (die Grundlage der App) und Python 3 (eine Programmiersprache),
- Samba (das Netzlaufwerk) und smbclient (für die Kopie auf ein NAS),
- ClamAV (einen Virenscanner für Dateien, die Gäste hochladen),
- avahi (damit der Name `layerholm.local` im Heimnetz funktioniert),
- eine Schrift für PDF-Rechnungen,
- Tesseract (liest den Text auf Belegen, abschalten mit `NO_OCR=1`).

Den Webserver Caddy (ein Programm, das Seiten ausliefert) richtet es nur mit `WITH_PROXY=1` ein. Abschalten kannst du `NO_SAMBA=1` und `NO_CLAMAV=1`.

Die Virensignaturen (die Liste bekannter Schädlinge) lädt ClamAV erst, wenn der Gast-Zugang an ist. Ohne Gast-Zugang lädst du sie mit `systemctl enable --now clamav-freshclam`.

**Arbeitsspeicher:** Die App allein braucht 150 bis 350 MB, bei 40 Druckern waren es im Test rund 310 MB. Mit ClamAV rechne ruhig mit rund 1 GB, beim Nachladen der Signaturen kurz mit bis zu 2 GB. Richtest du den Gast-Zugang mit `WITH_CLAMD=1` ein und hat der Rechner weniger als rund 3,5 GB, lädt ClamAV neue Signaturen nacheinander (`ConcurrentDatabaseReload no`). Dann braucht er weniger Speicher.

Der Container, den `proxmox-install.sh` anlegt, hat 2048 MB. Für die App reicht das, für ClamAV nur knapp. Gib ihm dann mehr Speicher oder lass ClamAV weg (`NO_CLAMAV=1`).

## Proxmox und Linux: von Hand einrichten

### Container in Proxmox von Hand anlegen

**Vorlage laden (einmalig)**
1. Links `local` (Speicher) → **CT-Vorlagen** → **Vorlagen**.
2. `debian-12-standard` (oder `debian-13-standard`) auswählen → **Herunterladen**.

**Container erstellen** (oben rechts **CT erstellen**)

| Reiter | Einstellung |
|---|---|
| Allgemein | Hostname `layerholm`, Passwort für root vergeben, „Unprivilegierter Container“ angehakt lassen (er hat dann weniger Rechte am Host) |
| Vorlage | die eben geladene Debian-Vorlage |
| Festplatten | 8 GB (4 GB gehen, wenn das Druckarchiv klein bleibt) |
| CPU | 1 Kern |
| Speicher | 2048 MB RAM, 512 MB Swap (mit `NO_CLAMAV=1` reichen 512 MB RAM) |
| Netzwerk | `vmbr0` (die Netzwerkbrücke des Hosts), IPv4: **DHCP** (der Router vergibt die Adresse selbst) |
| DNS | Standard lassen |

Am Ende „Nach Erstellung starten“ anhaken → **Fertigstellen**.

Öffne danach beim Container *Optionen* und stelle **Beim Booten starten** auf **Ja**. Sonst bleibt Layerholm nach einem Neustart des Proxmox-Rechners aus.

Merke dir die **CT-ID** (z. B. `102`).

**Feste IP in der FritzBox:** *Heimnetz → Netzwerk →* Gerät `layerholm` bearbeiten → „Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen“. So ändert sich die Adresse nie.

### App in den Container kopieren

Auf dem Windows-PC die Eingabeaufforderung oder PowerShell öffnen und **zuerst in den Ordner wechseln, in dem `layerholm.tar.gz` liegt** (Beispiel `C:\Temp`), sonst findet `scp` (Kopieren über das Netz) die Datei nicht:

```
cd C:\Temp
scp layerholm.tar.gz root@<PROXMOX-IP>:/root/
```

Oder mit vollem Pfad von überall: `scp C:\Temp\layerholm.tar.gz root@<PROXMOX-IP>:/root/`. Gefragt wird nach dem root-Passwort des Proxmox-Hosts.

Dann in der **Proxmox-Shell** (Knoten anklicken → **Shell**), `102` durch deine CT-ID ersetzen:

```
pct push 102 /root/layerholm.tar.gz /root/layerholm.tar.gz
pct enter 102
```

Jetzt bist du im Container:

```
cd /root
tar -xzf layerholm.tar.gz
bash layerholm/install.sh
```

Am Ende steht die Adresse, z. B. `http://layerholm.local:3000` oder `http://192.168.178.50:3000`. Darunter steht der Einrichtungscode. Du brauchst ihn für das erste Konto.

Mit `WITH_PROXY=1 bash layerholm/install.sh` richtet das Skript zusätzlich den Webserver **Caddy** ein (Adresse ohne `:3000`, Voraussetzung für `https-setup.sh`). Ohne diese Angabe gibt es keinen Webserver davor, denn ein Reverse-Proxy (ein Programm, das Anfragen an die App weiterreicht) gehört auf Systemebene, nicht in die App. Wo `install.sh` früher schon Caddy eingerichtet hat, bleibt er bei Updates bestehen; `NO_PROXY=1` lässt ihn weg.

Mit `exit` verlässt du den Container wieder.

## Netzwerk, Adresse und HTTPS

**Adresse ohne Portnummer (`layerholm.home`), nur mit Caddy (`WITH_PROXY=1`)**
Mit `WITH_PROXY=1` richtet `install.sh` im Container den Webserver **Caddy** auf Port 80 ein (nur, wenn Port 80 frei ist). Er leitet an die App (Port 3000) weiter. Damit gehen:
- `http://192.168.178.50` (ohne `:3000`): geht sofort.
- `http://layerholm.fritz.box`: geht, wenn das Gerät in der FritzBox `layerholm` heißt: *Heimnetz → Netzwerk →* Gerät `layerholm` bearbeiten → Name `layerholm`.
- `http://layerholm.home`: braucht einen eigenen DNS-Eintrag (eine Zeile im „Telefonbuch“ des Netzes, die einem Namen eine Adresse zuordnet), das kann die FritzBox nicht. Mit Pi-hole oder AdGuard Home: *Lokaler DNS-Eintrag* `layerholm.home → 192.168.178.50`. Nur für einen PC reicht auch eine Zeile in `C:\Windows\System32\drivers\etc\hosts`.

Ohne Caddy gelten dieselben Namen mit `:3000` dahinter (`http://layerholm.local:3000`). Die Adresse mit `:3000` funktioniert immer, ebenso alte QR-Etiketten. Neue Etiketten tragen die Adresse, unter der du die App gerade geöffnet hast.

**Reverse-Proxy auf einem anderen Gerät** (Nginx Proxy Manager, Traefik, Reverse-Proxy des NAS, auch im Docker-Netz)
Dann sieht Layerholm jede Anfrage nur von der Adresse des Proxys. Damit Zugriffe von außen erkannt werden (und z. B. die Zwei-Faktor-Pflicht für draußen greift), Layerholm **über den Proxy** öffnen und dort *Einstellungen › Konto & Benutzer › Zugriff von außen* aufrufen.

Dort steht, von welcher Adresse die Seite gerade aufgerufen wurde. Trage diese Adresse ins Feld „Reverse-Proxy auf einem anderen Gerät (IP-Adressen)“ ein. Es gelten nur Heimnetz-Adressen, höchstens 10. Ändern kannst du die Liste nur aus dem Heimnetz. Ein Proxy auf demselben Rechner (Caddy) gilt immer. Läuft Layerholm selbst unter Docker oder als Add-on, erreichst du die App von außen nur per VPN. Der Eintrag dient dann nur der richtigen Adresse im Heimnetz.

**Nur auf diesem Rechner (Linux):** Unter *Einstellungen › Konto & Benutzer › Erreichbar* (nur Admin) stellst du ein, ob Layerholm auch im Heimnetz erreichbar ist. Die Wahl gilt nach einem Neustart des Dienstes. Auf einem Server ohne Bildschirm lass *im Heimnetz* stehen, sonst kommst du nicht mehr drauf.

**Eigener DNS mit AdGuard Home (für `layerholm.home`)**
1. Proxmox: neuen Container anlegen (nächste freie Nummer, Debian 12, 1 Kern, 512 MB RAM, 2 GB Disk, Hostname `adguard`). Unter *Optionen* „Beim Booten starten“ auf **Ja**. In der FritzBox feste IP vergeben (wie oben).
2. Im neuen Container als root:
   ```
   apt-get update && apt-get install -y curl
   curl -s -S -L https://raw.githubusercontent.com/AdguardTeam/AdGuardHome/master/scripts/install.sh | sh -s -- -v
   ```
3. Im Browser `http://<adguard-IP>:3000` öffnen und die Einrichtung durchklicken: Weboberfläche auf Port **80**, DNS auf Port **53**, Benutzer und Passwort selbst wählen.
4. In AdGuard:
   - *Einstellungen → DNS-Einstellungen → Upstream-DNS-Server*: `192.168.178.1` eintragen (die FritzBox), übrige Einträge löschen, *Übernehmen*. So funktionieren auch `fritz.box`-Namen weiter.
   - *Filter → DNS-Umschreibungen → hinzufügen*: Domain `layerholm.home`, Antwort `192.168.178.50`.
5. FritzBox: *Heimnetz → Netzwerk → Netzwerkeinstellungen → IPv4-Einstellungen* → **Lokaler DNS-Server**: `<adguard-IP>` → Übernehmen.
6. Am Handy/PC WLAN kurz aus- und wieder einschalten (holt den neuen DNS), dann `http://layerholm.home` öffnen.

Wichtig: Danach fragen **alle Geräte** im Heimnetz AdGuard nach Namen. Ist der Container aus, geht für sie auch das Internet nicht mehr (Namen werden nicht aufgelöst). Notfall: in Schritt 5 das Feld wieder leeren und WLAN neu verbinden.
Klappt `layerholm.home` auf einem Gerät trotzdem nicht, fragt es vermutlich per IPv6 (die neuere Art von Netzadressen) direkt die FritzBox. Dann solltest du unter *Netzwerkeinstellungen → IPv6-Einstellungen* als DNSv6-Server ebenfalls AdGuard eintragen bzw. dort die Bekanntgabe des FritzBox-DNS abschalten.

**HTTPS mit echtem Zertifikat (eigene Domain oder DynDNS, ohne Portfreigabe)**
HTTPS ist die verschlüsselte Verbindung, das Zertifikat ein Ausweis dafür. DynDNS ist ein fester Name für deinen wechselnden Anschluss. Eine Portfreigabe wäre ein Loch im Router, die brauchst du nicht.

HTTPS braucht es für NFC (kurze Funkverbindung zum Lesen von Aufklebern) direkt in der App, eine saubere Installation als PWA (Web-App mit eigenem Symbol) und später ein Kamera-Livebild. Das Skript ist ein freiwilliger Helfer und **setzt Caddy voraus**. Fehlt er, führst du zuerst `WITH_PROXY=1 bash layerholm/install.sh` aus.

Wer schon einen eigenen Reverse-Proxy mit Zertifikat hat, braucht es nicht (Proxy-Adresse eintragen, siehe oben). Das Zertifikat kommt von Let's Encrypt. Geprüft wird über einen TXT-Eintrag (eine Textzeile im Namenseintrag deiner Domain), den das Skript über die Schnittstelle deines Anbieters anlegt. Am Router wird nichts geöffnet, die App bleibt im Heimnetz.

1. Im Container: `bash layerholm/https-setup.sh` und den Anbieter wählen: ddnss, DuckDNS, deSEC, dynv6, Dynu, Cloudflare, IONOS, Hetzner Cloud DNS, INWX, netcup, all-inkl (KAS), Porkbun, „Anderer Anbieter“ (jeder mit Unterstützung durch acme.sh (das Programm, das die Zertifikate holt), Liste: github.com/acmesh-official/acme.sh/wiki/dnsapi), „Caddy holt selbst“ (nur mit Portfreigabe 443), „Eigene Domain ohne DNS-Schnittstelle“ (z. B. Strato oder DomainFactory, kostenlos über DuckDNS, dynv6 oder deSEC) oder „Eigene Zertifikat-Dateien“ (du besorgst das Zertifikat selbst).
   - DynDNS (ddnss, DuckDNS): Name beim Anbieter (z. B. `meinname.ddnss.de`) und Vorname (Standard `layerholm`) → Zertifikat für `*.meinname.ddnss.de`. Bei ddnss vorher beim Host **Wildcard** und **TXT** einschalten.
   - Eigene Domain und übrige: die volle Adresse, z. B. `layerholm.meine-domain.de`.
   - Danach die Zugangsdaten (Token oder API-Key, das sind Ersatzpasswörter für Programme). Dauer 1–3 Minuten; das Zertifikat wird in Caddy eingetragen.
2. Den Namen zu Hause auf den Container zeigen lassen: in AdGuard › *Filter › DNS-Umschreibungen* bzw. Pi-hole › *Local DNS* `layerholm.meinname.ddnss.de → 192.168.178.50`.

   Ohne AdGuard/Pi-hole: beim Anbieter einen A-Eintrag mit der Container-IP anlegen (DynDNS: eigener Host nur für Layerholm) und in der FritzBox unter *Heimnetz › Netzwerk › Netzwerkeinstellungen › DNS-Rebind-Schutz* den Namen als Ausnahme eintragen.

   Am Handy „Privates DNS“ (Android) bzw. „iCloud Privat-Relay“ ausschalten, sonst wird der Name nicht gefunden.
3. Im Heimnetz `https://layerholm.meinname.ddnss.de` öffnen und die App neu zum Startbildschirm hinzufügen. In der App unter *Einstellungen › Benachrichtigungen & E-Mail* die „Adresse der App“ und unter *Einstellungen › Lager › QR-Codes und NFC* die Adresse für neue Codes setzen.

Die Zugangsdaten liegen nur im Container (acme.sh). Das Zertifikat erneuert sich alle 60 Tage selbst; eigene Dateien nicht. Erneut starten = Anbieter oder Namen wechseln. Änderst du die Adresse, bleibt die alte mit ihrem bisherigen Zertifikat erreichbar, bis es abläuft. Der alte Befehl `https-ddnss.sh` geht weiter (startet das Skript mit ddnss). `http://layerholm.home` und die gedruckten QR-Codes funktionieren weiter.

Weitere Seiten im selben Container (nur mit Caddy): in `/etc/caddy/Caddyfile` einen Block mit Name und Port ergänzen (Beispiel steht in der Datei), dann `systemctl reload caddy`. Bei Updates wird die Datei nicht überschrieben.

**Keine Portfreigabe einrichten.** Die App ist nur fürs Heimnetz bzw. den VPN-Zugang gedacht.
Wer zusätzlich ein Passwort möchte: im Container in `/etc/default/layerholm` die Zeile `APP_PASSWORD=...` aktivieren und `systemctl restart layerholm` ausführen.

## Freigabe für Druckdateien

Das Installationsskript richtet im Container eine Netzwerkfreigabe ein. Am Ende der Installation stehen Adresse und Benutzer, z. B.:

```
Freigabe für Druckdateien:  \\192.168.178.50\druckdateien
   Benutzer: druck
   Passwort anzeigen:  grep SMB_PASSWORD /etc/default/layerholm
```

Das Passwort steht im Container in `/etc/default/layerholm` (Zeile `SMB_PASSWORD=`); install.sh gibt es nicht aus, damit es in keinem Protokoll landet.

Die Datei ist nur für root und den Dienst lesbar (0600, höchstens 0640). Gib das Passwort nur über den Passwortmanager oder von Hand weiter, nie per Chat oder E-Mail.
Willst du ein eigenes Passwort, schreib es in der Datei hinter `SMB_PASSWORD=` und starte `bash layerholm/install.sh` noch einmal. Beim Entfernen von Layerholm
(`bash layerholm/install.sh --remove`) verschwinden die Freigabe, der Benutzer `druck` und die Datei mit.

### Datenordner oder Port ändern

So ziehst du die Daten im Container in einen anderen Ordner um, hier nach `/srv/layerholm`:

```bash
systemctl stop layerholm layerholm-gateway
cp -a /var/lib/layerholm /srv/layerholm
mv /var/lib/layerholm /var/lib/layerholm.alt
```

Trage danach in `/etc/default/layerholm` die Zeile `DATA_DIR=/srv/layerholm` ein und starte im entpackten Paketordner `bash layerholm/install.sh`. Das Skript stellt Dienst, Gast-Zugang und Netzwerkfreigabe um. Lies die Warnungen am Ende: Eigene Pfade ändert es nicht, es sagt dir aber, was du anpassen musst. Läuft alles, kannst du `/var/lib/layerholm.alt` löschen.

Änderst du `PORT`, starte `install.sh` ebenfalls neu. Einen selbst geschriebenen Eintrag im Caddyfile passt du selbst an.

**Port 445 ist schon belegt.** Läuft auf dem Rechner schon ein SMB-Server (die Technik hinter Netzlaufwerken, zum Beispiel auf einem NAS oder in einem Container mit Samba), richtet install.sh keine zweite
Freigabe ein. Es gäbe zwei SMB-Server und zwei Benutzerdatenbanken. Das Skript sagt es und macht sonst weiter. Du hast zwei Wege.
Erstens: Gib den Druckordner `/var/lib/layerholm/printfiles` über den vorhandenen Server frei. Zweitens: Binde die Freigabe deines NAS per Bind-Mount (ein Ordner wird an eine zweite Stelle eingeblendet) nach
`/var/lib/layerholm/printfiles` ein; in einem Proxmox-Container geht das mit `mp0` in der Container-Konfiguration. Mit `NO_SAMBA=1 bash layerholm/install.sh`
schaltest du die Freigabe von vornherein ab, mit `SMB_FORCE=1` erzwingst du sie.

**Am Windows-PC als Netzlaufwerk verbinden:**
1. Explorer öffnen → links *Dieser PC* → oben *… → Netzlaufwerk verbinden*.
2. Laufwerksbuchstabe wählen (z. B. `D:`), Ordner: `\\192.168.178.50\druckdateien`.
3. „Verbindung mit anderen Anmeldeinformationen herstellen“ anhaken → Benutzer `druck` und Passwort eingeben, „Anmeldedaten speichern“ anhaken.

**In Bambu Studio:** Platte slicen → Pfeil neben *Druckplatte drucken* → *geslicte Druckplatte exportieren* (bzw. *Datei → Exportieren → geslicte Druckplatte*) → auf dem Netzlaufwerk speichern.

**In der App:** *Drucker › Druck erfassen*, Abschnitt „Selbst erfassen“. Die Datei erscheint in der Liste, Werte sind vorausgefüllt. Nach dem Speichern wird die Datei gelöscht.

## Zusatzprogramme und Anschlüsse

- **Druckersuche unter Docker:** Im Bridge-Netz (dem abgeschotteten Netz von Docker) kommen die Meldungen der Bambu-Drucker nicht an. Trag IP und Seriennummer dann vom Display ab.
- **Druckdatei holen:** Die App holt die Druckdatei per FTPS (verschlüsselte Dateiübertragung, Port 990, gleicher Zugangscode) vom Drucker. Beim Senden an einen Bambu-Drucker überträgt sie die Datei über denselben Port.
- **Kamerabild:** A1, A1 mini, P1P und P1S liefern über Port 6000 und brauchen kein ffmpeg. Die übrigen Bambu-Modelle senden einen Videostream über Port 322, das Einzelbild holt ffmpeg. Im Docker-Abbild ist ffmpeg enthalten, unter Linux installierst du es einmal mit `apt install -y ffmpeg`. Liegt ffmpeg an einem ungewöhnlichen Ort, trägst du den vollständigen Pfad in `LAYERHOLM_FFMPEG` ein (zum Beispiel `LAYERHOLM_FFMPEG=/opt/ffmpeg/bin/ffmpeg`).
- **Zeitraffer:** Dafür braucht der Server ffmpeg (`apt install -y ffmpeg`).
- **Raise3D Pro2 und Pro2 Plus:** Die App liest über die lokale Remote Access API auf Port 10800.

## Schnittstellen für Geräte und Skripte

- **Waage:** Die Waage schickt `POST /api/scale` mit Kopfzeile `X-Scale-Key` und z. B. `{"grams": 1234.5, "uid": "04A1B2…", "url": "http://…/R/7"}`. Die App erkennt die Rolle, zieht die Leerspule ab und antwortet mit `line1`/`line2` fürs Display und der Farbe der Rolle. Ordnet sie dabei einen Chip oder Deckel zu, steht `assigned: true` in der Antwort. Der Geräteschlüssel darf außerdem nur `POST /api/scale/recent` (mit `offset` für die nächste Seite), `POST /api/scale/pending` und `POST /api/scale/<Messung>/book`. `pending` geht auch dann, wenn nur „Rest mit Waage wiegen“ an ist. Mehr als 120 Anfragen pro Minute mit demselben Schlüssel beantwortet die App mit 429. Mehrere Waagen unterscheidet sie am Feld `scale` (Name, höchstens 32 Zeichen).
- **TigerTag:** Schick die Seiten 4–39 als Hex an `POST /api/spooltag/raw` `{ "uid": "…", "hex": "…" }`. Die Antwort enthält Hersteller, Material, Farbe, Gewicht und Rest.
- **Umziehen per Skript:** `GET /api/migration/export` und `POST /api/migration/import`, die alten Pfade `/api/umzug/export` und `/api/umzug/import` gelten weiter.
- **Rechnungsdaten:** Belege liegen in der Tabelle `invoices` (Rechnung 380, Stornorechnung und Gutschrift 381 mit Bezug), Nummernkreis `JJJJ-NNN` gemeinsam, nie doppelt. Der Inhalt ist beim Erstellen eingefroren (`invoices.data`). Zahlungen liegen in `payments` (auch Rückzahlungen). XRechnung 3.0 (UBL) je Beleg: `GET /api/invoices/<id>/xml`.

- **API-Schlüssel** (Funktion *API-Schlüssel und Webhooks*, ab Werk aus): *Einstellungen › Datensicherung & Export*. Neue Schlüssel beginnen mit `lh_`. Schlüssel aus früheren Fassungen mit `ds_` gelten weiter.
- **Antworten, die ein eigenes Skript beachten sollte.** Der Text in `error` nennt jeweils den Grund.
  - `409` mit `"duplicate": true`: Den Beleg mit dieser Nummer vom selben Shop hast du schon gebucht. Willst du ihn trotzdem buchen, sende die Anfrage noch einmal mit `"allow_duplicate": true`. Ein `409` ohne `duplicate` hat andere Gründe, zum Beispiel dieselbe Buchung zweimal innerhalb von 5 Sekunden.
  - `409` beim Ausschalten eines Druckers (`POST /api/printer/power`), wenn der Text mit „Trotzdem ausschalten?“ endet: Sende die Anfrage noch einmal mit `"anyway": true`. Andere Sperren lassen sich so nicht übergehen.
  - `403` bei `POST /api/printer/power`: Ein API-Schlüssel darf keine Steckdose schalten, das geht nur mit der Anmeldung eines Admins. Außerdem muss *Einstellungen › Funktionen › Drucker aus- und einschalten* eingeschaltet sein.
  - `507`: Der Speicher ist voll, oder der Dienst darf in den Ordner nicht schreiben.
  - `503`: Schreiben oder Lesen ist gescheitert, oder ein anderes Programm sperrt die Datenbank. Behebe die Ursache und sende die Anfrage noch einmal.

## Sicherung und Speicher für Betreiber

- **Proxmox-Backup:** *Rechenzentrum → Backup → Hinzufügen*, den Container auswählen, z. B. täglich. Damit ist alles gesichert. Die Daten liegen im Container unter `/var/lib/layerholm/` (Datenbank, `backups/`, `printfiles/`).

- **Festplatte vergrößern (Proxmox):** vorher prüfen, ob `local-lvm` genug frei hat, Backup machen. Container › *Ressourcen* › *Root-Disk* › *Volume-Aktion › Größe ändern* › Größenzuwachs z. B. `4` (GiB, wird dazugerechnet). Oder auf dem Host: `pct resize <CT-ID> rootfs +4G`. Geht im laufenden Betrieb, das Dateisystem wächst mit; prüfen im Container mit `df -h /`. Verkleinern geht nicht.
- **Größe und Dauer:** Nach einem Jahr mit 40 Druckern ist die Datenbank rund 125 MB groß. Ein Nachtpaket ist nicht komprimiert und etwa so groß wie die Datenbank. Beim Zurückspielen kann die App einige Sekunden lang nicht antworten.
- **Abgebrochenes Zurückspielen:** Scheitert es, legt die App die ersetzten Dateien zurück. Ging dabei der Rechner aus, liegen die Dateien von vorher in `backups/replaced-files-…`. Kopiere zurück, was dir fehlt, oder spiele die Sicherung noch einmal ein, und lösche den Ordner danach.

### Verschlüsselung ohne Oberfläche ausschalten

**Schlüssel der Verschlüsselung unbrauchbar:** Fehlt der Schlüssel oder ist er beschädigt, schreibt Layerholm keine Sicherung und legt nie eine unverschlüsselte an. Zurückspielen und „Alles zurücksetzen“ bleiben dann gesperrt.

  Die Meldung nennt zwei Auswege: unter *Einstellungen › Datensicherung & Export* die Verschlüsselung mit einem neuen Passwort neu einrichten oder bewusst ausschalten. Braucht der Start einen Stand für den Umstieg auf die englischen Namen, startet Layerholm in diesem Zustand nicht, und du erreichst die Oberfläche nicht.

  Dann schaltest du die Verschlüsselung auf der Kommandozeile aus. Der Befehl `--encryption-off` tut dasselbe wie der Knopf „Verschlüsselung bewusst ausschalten“ und trägt dasselbe ins Protokoll ein. Er wirkt nur bei unbrauchbarem Schlüssel; bei gutem Schlüssel lehnt er ab, dann schaltest du in der Oberfläche mit Passwort aus.

  Die Abbruchmeldung beim Start nennt den Befehl mit den Pfaden deiner Installation. Hilfe: `--encryption-off --help`. Neue Sicherungen liegen danach im Klartext, ältere verschlüsselte öffnest du weiter mit ihrem Passwort. Richte die Verschlüsselung danach neu ein.
  - Linux und Proxmox (als root): `systemctl stop layerholm`, `set -a; . /etc/default/layerholm; set +a`, `runuser -u layerholm -- node /opt/layerholm/server.js --encryption-off`, `systemctl start layerholm`.
  - Windows (PowerShell als Administrator): `Stop-Service Layerholm`, `$env:DATA_DIR = 'C:\ProgramData\Layerholm'`, `& 'C:\Program Files\Layerholm\runtime\node.exe' --disable-warning=ExperimentalWarning 'C:\Program Files\Layerholm\app\server.js' --encryption-off`, `Start-Service Layerholm`. Auf Windows 11 geprüft.
  - Docker (im Ordner mit der `docker-compose.yml`): `docker compose run --rm -e GATEWAY_ENABLED=0 layerholm node server.js --encryption-off`, danach `docker compose up -d`. Auf Debian 12 mit Docker geprüft.
  - Home Assistant: im Container des Add-ons `docker exec -it $(docker ps -qf 'name=_layerholm$') node server.js --encryption-off` (der Befehl findet den Container selbst), danach das Add-on neu starten. Unter Docker ist er geprüft, im Add-on bisher nur der Aufruf der Hilfe mit `--encryption-off --help`.

## Wer hält die Pakete aktuell

install.sh installiert die Pakete, aber es aktualisiert sie nicht. Layerholm selbst aktualisierst du mit install.sh ([INSTALLATION.md](INSTALLATION.md#proxmox-und-linux)). Alles andere kommt von Debian:
Node.js, Samba, Caddy, ClamAV, Tesseract. Richte dafür die automatischen Sicherheitsupdates ein:

```
apt-get install unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades
```

Danach installiert Debian Sicherheitsupdates von selbst. Läuft `clamav-freshclam` (mit dem Gast-Zugang), lädt es neue Virensignaturen von selbst. Die Texte zu den Druckerfehlern (HMS) holt die App wöchentlich, wenn ein Bambu-Drucker eingetragen ist. Auch die Filament-Datenbank lädt sie nur bei Bedarf. Eine neue Installation verbindet sich von selbst nur, um nach neuen Versionen zu suchen.
Sind die Fehlertexte älter als 30 Tage, zeigt *Mehr › Status & Updates* einen gelben Hinweis. Die Virensignaturen werden dort nach 3 Tagen gelb und nach 14 Tagen rot.
Die App installiert nichts selbst.

## Updates

Die Schritte stehen je Weg in [INSTALLATION.md](INSTALLATION.md). Neue Felder und Tabellen ergänzt Layerholm beim Start von selbst.

Den Befehl zum Laden und Einspielen zeigt dir auch die App: Fenster *Update verfügbar* › *So installierst du*. Er prüft die Prüfsumme der Datei, wenn GitHub eine liefert. **Noch nicht geprüft:** dieser Befehl und die Anzeige auf echten Proxmox-, Docker-, Home-Assistant- und Windows-Installationen.

### Updates auf Klick einspielen (Linux/Proxmox, ab Werk aus)

Windows steht im nächsten Abschnitt. **Geprüft** in einem Proxmox-Container mit Debian 12, dort auch mit einem echten Release von GitHub, noch nicht auf einem Raspberry Pi. Mit dem Update-Helfer spielt *Jetzt installieren* die neue Version selbst ein. Die App läuft weiter ohne besondere Rechte. Sie legt nur den Namen der Version in eine Datei, den Rest macht ein eigener Dienst mit allen Rechten.

**Einrichten**, im entpackten Paketordner:

```bash
WITH_UPDATE_HELPER=1 bash layerholm/install.sh      # Raspberry Pi: sudo davor setzen
```

Bei einem neuen Proxmox-Container geht es gleich mit: `WITH_UPDATE_HELPER=1 bash proxmox-install.sh`. Danach schaltest du in der App unter *Einstellungen › Funktionen* *Updates auf Klick einspielen* ein. Spätere Updates von Hand behalten den Helfer und erneuern ihn.

**Was der Helfer tut:** Er lädt nur von der Projektseite auf GitHub, nur eine neuere Version und nur mit gültiger Signatur. Vor dem Anhalten fragt er die App, ob ein Druck läuft.

Er spielt das Paket mit `install.sh` ein und übernimmt die Schalter der letzten Installation (`NO_SAMBA`, `WITH_GATEWAY`, `WITH_PROXY` und die anderen). Startet die neue Version nicht, holt `install.sh` die alte zurück. Ein API-Schlüssel kann kein Update starten.

**Nachsehen:** `journalctl -u layerholm-update`, das Protokoll liegt in `/var/log/layerholm-update.log`, der letzte Stand in `/var/lib/layerholm-update/status.json`.

**Zurück zur vorigen Version** nach einem Update auf Klick:

```bash
bash /var/lib/layerholm-update/package/layerholm/install.sh --rollback
```

**Entfernen:** `bash layerholm/install.sh --remove-update-helper`. `--remove` entfernt den Helfer mit.

### Updates auf Klick einspielen (Windows, ab Werk aus)

**Geprüft** in einer virtuellen Maschine mit Windows 11 mit einem nachgestellten Release, noch nicht mit einem echten Release von GitHub.

**Einrichten:** Starte `Layerholm-Setup.exe` und setze bei „Update-Helfer einrichten“ den Haken. Das geht auch bei einer vorhandenen Installation, Daten und Einstellungen bleiben. Der Haken schaltet in der App *Einstellungen › Funktionen › Updates auf Klick einspielen* mit ein. Schaltest du das dort später aus, bleibt es auch nach dem nächsten Update aus. Ohne Fenster: `Layerholm-Setup.exe /VERYSILENT /MERGETASKS=updatehelper`.

**Was der Helfer tut:** Das Setup legt die Windows-Aufgabe `Layerholm-Update` an. Sie hat keinen Zeitplan. Der Dienst von Layerholm darf sie starten, ändern darf er sie nicht. Können andere Benutzer den Programmordner austauschen, zum Beispiel unter `D:\Tools`, hält das Setup an und ändert nichts. Wähle dann einen Ordner unter `C:\Program Files` oder nimm den Haken beim Helfer weg. Die Aufgabe läuft mit allen Rechten (SYSTEM). Sie lädt nur von der Projektseite auf GitHub, nur eine neuere Version und nur ein Setup mit gültiger Signatur. Vorher fragt sie die App, ob ein Druck läuft. Dann startet sie das Setup ohne Fenster mit der Auswahl deiner letzten Installation. Startet die neue Version nicht, kommt die alte zurück.

**Windows sperrt das Setup:** Es hat kein gekauftes Zertifikat, die „Intelligente App-Steuerung“ kann es deshalb ablehnen. Die App nennt dir dann diesen Grund, die alte Version läuft weiter. Schalte die Sperre dafür nicht aus. An einem echten Rechner ist dieser Fall noch nicht geprüft.

**Nachsehen:** Im Programmordner (Standard `C:\Program Files\Layerholm`) liegen unter `update-state` das Protokoll `update.log`, das Protokoll des Setups `setup.log` und der letzte Stand `status.json`. Den Ordner öffnen nur Administratoren.

**Nach einem Stromausfall mitten im Update:** Startet Layerholm danach nicht, führe `Layerholm-Setup.exe` von der Projektseite noch einmal aus. Deine Daten bleiben.

**Zurück zur vorigen Version:** Startmenü, **Layerholm Vorige Fassung wiederherstellen**.

**Entfernen:** Starte das Setup noch einmal und nimm den Haken weg. Die Deinstallation entfernt den Helfer mit.

## Einzelheiten zum Rückweg

### Linux und Proxmox

`install.sh` prüft den Start selbst, in zwei Stufen:

1. **Vorprobe:** Vor dem Tausch startet das Skript die neue Fassung kurz mit leerer Datenbank auf einem freien Port, während die bisherige weiterläuft. Startet sie nicht (fehlende Datei, Syntaxfehler, zu altes Node), bricht das Update ab, nichts wird verändert, und die Fehlerzeilen stehen im Terminal. Abschalten nur im Notfall: `NO_PROBE=1 bash layerholm/install.sh`.
2. **Start-Prüfung:** Nach dem Austausch wartet das Skript bis zu 60 Sekunden, bis der Dienst aktiv ist und die Prüfseite `/health` zweimal hintereinander antwortet. Danach beobachtet es den Dienst noch 30 Sekunden im Dauerbetrieb (`STABLE_SECONDS=30`, mit `0` entfällt das).

   Sonst holt es **die bisherige Fassung selbst zurück**, startet sie, schreibt `FEHLER: Die neue Fassung läuft nach 60 s nicht …` und endet mit Rückgabewert 1 (das Zeichen für „fehlgeschlagen“). Bricht deine SSH-Sitzung mitten im Update ab, rollt das Skript ebenfalls zurück.

   Die verworfene Fassung bleibt unter `/opt/layerholm.failed` liegen (nur die jüngste), das Dienstprotokoll des Fehlstarts unter `/var/log/layerholm-update-fehler.log`. Die alte Fassung läuft dann wie vor dem Update, das neue ist nicht eingespielt.

   Auch nach einem Abbruch oder bei voller Platte läuft wieder die alte Fassung, und `--rollback` führt dann zu der Version davor. Was das Skript ab dem ersten Anhalten der Dienste ausgegeben hat, steht in `/var/log/layerholm-install.log` (nur für root).

   Wartezeit ändern: `PROBE_SECONDS=120 bash layerholm/install.sh` (langsamer Pi).

Nach einem geglückten Update bleibt die bisherige Fassung in `/opt/layerholm.previous` liegen (bis zum nächsten Update). Spielst du dieselbe Fassung ein zweites Mal ein, bleibt die vorige unverändert, `--rollback` führt dann weiter zur echten Vorgängerin.

`--rollback` funktioniert auch, wenn in `/etc/default/layerholm` ein `HOST=` steht. Wenn die neue Fassung zwar läuft, du aber lieber zurück willst, genügt im entpackten Paketordner:

```bash
bash layerholm/install.sh --rollback
```

Das tauscht die beiden Fassungen, startet den Dienst und meldet, ob er läuft. Noch einmal aufgerufen, geht es wieder vor. Ist der Gast-Zugang eingerichtet, tauscht es ihn mit, legt seine Dienstdatei zurück und prüft ihn.

Hat der Gast-Zugang seine Datenbank inzwischen auf ein neueres Schema gehoben, setzt der Rückweg sie vor dem Tausch auf das Schema des vorigen Gast-Zugangs zurück (mit dem Programm der neuen Fassung, `server.js --names-back-for`); Gäste und Wünsche bleiben. Scheitert das, bleibt die neue Fassung installiert und die Meldung nennt den Grund.

**Die Datenbank** bleibt, wie sie ist. Neue Fassungen ergänzen sie nur (neue Tabellen und Felder), und jede Fassung seit v2026.12.26 startet damit.

Die Fassung kommt aus dem Release-Paket. Installierst du aus einem Klon (mit Git) oder aus dem ZIP der Quelltexte, bildet Layerholm sie aus Git oder aus dem Inhalt der Programmdateien, zum Beispiel `2026-12-24 (Quelltext 1a2b3c4d)`. Jeder geänderte Stand bekommt eine neue Fassung. Eine Meldung zu einer neuen Version kommt dort erst, wenn das Release von einem späteren Tag ist.

Beim ersten Start einer neuen Fassung sichert die App vorher den Datenbankstand (*Einstellungen › Datensicherung & Export › Stand vorher*, Name `before-update-<vorige Fassung>.db`, bis zum 22.12.2026 `vorher-update-<vorige Fassung>.db`; die letzten zwei bleiben, längstens 90 Tage, andere Stände verdrängen sie nicht, ein Neustart nach Absturz sichert nicht erneut).

Macht die alte Fassung mit der Datenbank Probleme, diesen „Stand vorher“ zurückspielen. Das Proxmox-Backup bleibt der sicherste Weg.

### Windows

Das Setup behält die bisherige Fassung als Ordner `app.old` im Installationsordner (meist `C:\Program Files\Layerholm`), statt sie zu löschen. Nach dem Dienststart wartet es bis zu 40 Sekunden auf die App.

Läuft sie nicht, stellt das Setup die bisherige Fassung selbst wieder her und zeigt eine Meldung; das Update ist dann nicht eingespielt.

Das Setup legt vor dem Kopieren die Marke `.setup-running` in den Ordner `app` und löscht sie danach: Bricht ein Update beim Kopieren ab, erkennt das nächste Setup den halben Ordner und stellt `app.old` wieder her.

Im stillen Modus (`/SILENT`) endet das Setup nach einem Rückroll mit Rückgabewert 10 (zurückgerollt, läuft), 11 (zurückgerollt, läuft nicht), 12 (Erstinstallation läuft nicht) oder 13 (nicht zurückgerollt, weil der alte Datenstand fehlt); 0 bedeutet in Ordnung.

**Geprüft** auf Windows 11 (Testrechner, nicht Dauerbetrieb): Update, Rückroll bei Startfehler (Rückgabewert 10, 12 und 13, mit und ohne Verschlüsselung), ein nachgestellter Abbruch beim Kopieren (Marke `.setup-running`) und der Rückweg mit dem Skript.

Das Protokoll des Dienstes steht in `logs` im Installationsordner, das Setup-Protokoll mit `Layerholm-Setup.exe /LOG=C:\Temp\setup.log`.

Läuft die neue Fassung, du willst aber zurück: Öffne im Startmenü **Layerholm Vorige Fassung wiederherstellen** (Windows fragt nach Administratorrechten).

Das Skript `rollback-windows.ps1` im Installationsordner zeigt beide Fassungen, fragt vor jeder Änderung nach, hält den Dienst an, tauscht `app` und `app.old`, startet den Dienst und prüft, ob die App antwortet. Derselbe Aufruf noch einmal geht wieder vor.

Beim nächsten Update ersetzt das Setup `app.old` durch die dann bisherige Fassung. Führst du dasselbe Setup noch einmal aus (zum Reparieren), bleibt `app.old` die Fassung davor. Von Hand, mit PowerShell als Administrator: `powershell -ExecutionPolicy Bypass -File "C:\Program Files\Layerholm\rollback-windows.ps1"`. Mit `-Check` zeigt es nur die Warnung, mit `-Yes` fragt es nicht nach.

Bei einem Absturz des Setups mitten im Kopieren: das Setup einfach noch einmal ausführen, `app.old` bleibt dabei erhalten. Auch hier gilt für die Datenbank: *Einstellungen › Datensicherung & Export › Stand vorher*.

### Docker

Mit Compose v2 kannst du `up -d` durch `up -d --wait --wait-timeout 180` ersetzen. Das endet mit einem Fehler, wenn der Container nicht „healthy“ wird (der Test fragt `/health` ab; der erste Treffer kann bis zu 90 Sekunden dauern). Mit Compose v1 (`docker-compose`) fehlt `--wait`.

Dort prüfst du nach dem Start mit `docker-compose ps`, ob der Container „healthy“ meldet.

Den Datenordner selbst nie ersetzen oder löschen. Auf Synology und anderen NAS geht dasselbe über den Container Manager: das Abbild `layerholm:vorige` bleibt dort in der Abbildliste liegen; die Befehle führst du in einem SSH-Fenster aus.

**Auf Debian 12 mit Docker geprüft** (Release-Paket, Update und Rückweg, auch mit Verschlüsselung). Auf Synology und anderen NAS ist der Weg nicht geprüft, ebenso wenig auf ARM.

### Home Assistant

Das Add-on meldet dem Supervisor eine Watchdog-Adresse. Ob er das Add-on bei einem Ausfall neu startet, hängt am Schalter *Watchdog* auf der Add-on-Seite. Schalte ihn ein, er ist ab Werk aus. Einen automatischen Rückweg auf die vorige Fassung gibt es hier nicht.

Stellst du eine Sicherung von Home Assistant wieder her, sind die eigenen Sicherungen der App (Nachtpakete, „Stand vorher“) danach weg, ältere Stände liegen nur noch auf dem NAS (siehe `DOCS.md` des Add-ons).

## Entfernen unter Linux und Proxmox: was wegkommt und was bleibt

```
bash layerholm/install.sh --remove --keep-data    # Dienste, Programm, Freigabe und Caddyfile weg, Daten bleiben
bash layerholm/install.sh --remove                     # zusätzlich alle Daten löschen (fragt vorher nach)
```

Das Skript hält `layerholm` und `layerholm-gateway` an und schaltet sie ab, löscht die Dienstdateien und den Programmordner und nimmt den Abschnitt `[druckdateien]`
samt Benutzer `druck` aus Samba. Den Caddyfile ändert es nur, wenn er von Layerholm stammt (Kennzeichen `layerholm-proxy`); die alte Datei kommt zurück. Ohne `--yes`
fragt es vor dem Löschen nach; ohne Terminal bricht es ab. Am Ende steht, was liegen bleibt: die Systempakete, die Sicherungskopien `smb.conf.before-remove` und
`Caddyfile.before-remove`, die Daten (bei `--keep-data`) und der Befehl zum Entfernen der Pakete.

Zwei Reste nennt es auch: Der Dienst `avahi-daemon` und, falls eingeschaltet, `clamav-freshclam` laufen weiter (`systemctl disable --now clamav-freshclam avahi-daemon.socket avahi-daemon` hält sie an; entfernst du die Pakete, erledigt sich das).

Die Paketquelle für Node.js bleibt (`rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/preferences.d/nodejs /etc/apt/preferences.d/nsolid /usr/share/keyrings/nodesource.gpg && apt-get update`). Erneut installieren geht mit `bash layerholm/install.sh`; liegen
noch Daten, findet die App sie wieder. Welche Dateien install.sh anlegt, steht im Abschnitt „Was install.sh auf dem Rechner ändert“ unten.

## Was install.sh auf dem Rechner ändert

Jede Datei außerhalb des Programmordners, die install.sh anlegt oder ändert, wer sie schreibt und wie du sie zurücknimmst (gleiche Tabelle wie in `SECURITY.md`):

| Datei oder Ordner | Wer schreibt | Seit wann | Wie zurück |
| --- | --- | --- | --- |
| `/opt/layerholm` | install.sh (Programmdateien) | erste Installation | `bash install.sh --remove`; nach einem Update liegt die vorige Fassung in `/opt/layerholm.previous` (`--rollback`) |
| `/var/lib/layerholm` | die App (Daten, Rechte 750), install.sh legt den Ordner an | erste Installation | bleibt bei `--keep-data`; ohne diese Angabe löscht `--remove` ihn |
| `/var/lib/layerholm-gateway` | der Gast-Zugang, install.sh legt Ordner und `gateway.env` an | seit dem Gast-Zugang | wie der Datenordner |
| `/etc/default/layerholm` | install.sh (Einstellungen, später `SMB_PASSWORD`, `GATEWAY_URL` und `GATEWAY_KEY_FILE`) | erste Installation | `--remove` löscht sie, `--keep-data` lässt sie liegen |
| `/etc/systemd/system/layerholm.service` | install.sh bei jeder Installation und jedem Update | erste Installation | `--remove`; beim Update liegt die alte Datei kurz als `/opt/layerholm.service.old` |
| `/etc/systemd/system/layerholm-gateway.service` | install.sh, nur wenn sich die Datei im Paket geändert hat | seit dem Gast-Zugang (bis 16.12.2026 hieß sie layerholm-pforte.service; install.sh stellt sie beim Update um) | `--remove` |
| `/etc/samba/smb.conf` | install.sh hängt den Abschnitt `[druckdateien]` an, nur wenn Port 445 frei ist und `NO_SAMBA` nicht gesetzt ist | erste Installation | `--remove` nimmt den Abschnitt heraus und legt `smb.conf.before-remove` an |
| `/etc/caddy/Caddyfile` | install.sh, nur mit `WITH_PROXY=1` und nur wenn das Kennzeichen `layerholm-proxy` fehlt; die alte Datei bleibt als `Caddyfile.orig` | seit WITH_PROXY | `--remove` legt `Caddyfile.orig` zurück |
| `/etc/clamav/clamd.conf` | install.sh setzt einzelne Werte, wenn clamd da ist (Sofortscan des Gast-Zugangs) | seit dem Gast-Zugang | von Hand: `LocalSocketMode`, `StreamMaxLength`, `MaxFileSize`, `AlertExceedsMax`, `ConcurrentDatabaseReload` auf die Werte deiner Wahl setzen |
| `/etc/apt/sources.list.d/nodesource.sources`, dazu `/etc/apt/preferences.d/nodejs` und `nsolid` und `/usr/share/keyrings/nodesource.gpg` | das Skript von NodeSource, das install.sh startet, wenn Node.js 24 fehlt | erste Installation | `rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/preferences.d/nodejs /etc/apt/preferences.d/nsolid /usr/share/keyrings/nodesource.gpg && apt-get update` |
| `/var/log/layerholm-update-fehler.log` und `/var/log/layerholm-install.log` | install.sh (Ausgabe eines Updates, Fehlerprotokoll eines gescheiterten Updates) | erste Installation oder erstes Update | `--remove` |
| `/etc/avahi/avahi-daemon.conf` | install.sh kommentiert `rlimit-nproc` aus (nur nötig im Proxmox-Container) | seit mDNS | von Hand das `#` vor `rlimit-nproc=` entfernen |
| `/usr/local/lib/layerholm` | install.sh, nur mit `WITH_UPDATE_HELPER=1` (Helfer, öffentlicher Schlüssel, Schalter der letzten Installation) | seit dem Update-Helfer | `--remove-update-helper` oder `--remove` |
| `/etc/systemd/system/layerholm-update.path` und `layerholm-update.service` | install.sh, nur mit dem Helfer | seit dem Update-Helfer | `--remove-update-helper` oder `--remove` |
| `/var/lib/layerholm-update` und `/var/log/layerholm-update.log` | der Update-Helfer (Stand, letztes Paket, Protokoll) | seit dem Update-Helfer | `--remove-update-helper` oder `--remove` entfernt Ordner und Protokoll |

## Nützliche Befehle im Container

```
systemctl status layerholm      # läuft es?
journalctl -u layerholm -n 50   # letzte Meldungen / Fehler
systemctl restart layerholm     # neu starten
```

## Sonderfälle je Weg

### Sonderfälle Windows

**Setup (empfohlen).** `Layerholm-Setup.exe` installiert nach `C:\Program Files\Layerholm` und bringt Node.js mit. Den Ordner kannst du im Setup ändern, ein Update schlägt den gewählten Ordner wieder vor. Das Setup richtet den Windows-Dienst „Layerholm“ ein.

**Wer darf Layerholm öffnen?** Auf der Setup-Seite **„Erreichbar“** wählst du:

- *Auf diesem PC und im Heimnetz* (wie bisher), oder
- *Nur auf diesem PC*. Dann kommt nur der Browser an diesem Rechner an Layerholm heran, und das Setup öffnet keine Regel in der Firewall (dem Türsteher, der Verbindungen von außen filtert).

Ein Update behält die Wahl. Später stellst du sie in der App um (*Einstellungen › Konto & Benutzer › Erreichbar*) und startest danach den Dienst neu. Wählst du im Setup bewusst neu, ersetzt das die Einstellung aus der App. Zurück ins Heimnetz geht unter Windows nur über das Setup, weil nur es die Firewall-Regel anlegt. Der Gast-Zugang bleibt in beiden Fällen im Heimnetz erreichbar.

Technisch ist die Wahl im Setup nur eine Vorgabe (die Umgebungsvariable `LAYERHOLM_BIND_DEFAULT=local`, also eine Einstellung, die dem Dienst beim Start mitgegeben wird). Die Einstellung in der App hat Vorrang, die Variable `HOST` sperrt beides.

**HTTPS (ab Werk aus).** Auf der Setup-Seite **„HTTPS“** wählst du dein eigenes Zertifikat und den Schlüssel, beide als PEM-Datei auf diesem PC, der Schlüssel ohne Passwort. Das Setup erzeugt kein Zertifikat. Als Port gehen 443 und 1024 bis 65535 (normal 8443). Der Dienst (Konto „Lokaler Dienst“) muss beide Dateien lesen können. Er liest sie dort, wo sie liegen, eine erneuerte Datei gilt also von selbst. Fehlt eine Datei, läuft die App über http weiter, und *Mehr › Status & Updates* nennt den Grund. Gib den Port nie im Router frei. Hattest du HTTPS in der Variante mit `start-windows` eingerichtet, übernimmt das Setup diese Angaben nicht: Trag Zertifikat, Schlüssel und Port auf der Seite „HTTPS“ neu ein.

Du kannst HTTPS auch in der App einrichten (*Einstellungen › Konto & Benutzer › HTTPS*, nur Admins, ab Werk aus). Die Wahl in der App gilt vor der des Setups, bis du im Setup neu wählst. Die App legt keine Firewall-Regel an. Die Seite zeigt dir dafür einen Befehl für PowerShell als Administrator.

**Stille Installation** (ohne Fenster, für Fortgeschrittene). Diese Angaben hängst du an den Aufruf an:

- `/HTTPS=on` oder `/HTTPS=off`, `/HTTPSPORT=8443`, `/TLSCERT="C:\Pfad\fullchain.pem"`, `/TLSKEY="C:\Pfad\privkey.pem"`: eigenes HTTPS.
- `/LISTEN=local` oder `/LISTEN=network`: wer Layerholm öffnen darf.
- `/DATA="D:\Ordner"`: der Datenordner.
- `/ACCESS=library`, `locked` oder `open`: wer die Dateien lesen darf. `library` heißt: nur Administratoren, Bibliothek und Druckordner aber alle Benutzer. `locked` heißt: alles nur Administratoren. `open` heißt: alle Benutzer dürfen lesen. Liegt die Bibliothek oder der Druckordner über eine Verknüpfung woanders, ändert das Setup dort keine Rechte. Setze sie am Ziel selbst. Nutzt du den Gast-Zugang, verweigere dort auch dem Konto `NT SERVICE\LayerholmGateway` den Zugriff.

**Daten.** Sie liegen unter `C:\ProgramData\Layerholm`, beim Setup änderbar.

**Update.** Führe die neue `Layerholm-Setup.exe` aus. Das Setup hält den Dienst an, legt die bisherige Fassung als `app.old` zur Seite, ersetzt das Programm und prüft den Start. Läuft die neue Fassung nicht, kommt die bisherige zurück ([Zurück zur vorigen Fassung – Windows](INSTALLATION.md#zurück-zur-vorigen-fassung--windows)). Die Daten bleiben.

**Deinstallieren.** *Einstellungen › Apps › Installierte Apps › Layerholm › Deinstallieren*. Das entfernt Dienste, Firewall-Regeln, Programmordner und Einträge im Startmenü. Die Daten bleiben liegen: der Datenordner (`C:\ProgramData\Layerholm`) und, falls du den Gast-Zugang eingerichtet hattest, `C:\ProgramData\Layerholm-Gateway` mit den Daten deiner Gäste.

Willst du alles entfernen, löschst du beide Ordner von Hand. Für `Layerholm-Gateway` öffnest du PowerShell (ein Eingabefenster von Windows) als Administrator und gibst `Remove-Item -Recurse -Force 'C:\ProgramData\Layerholm-Gateway'` ein. Danach sind die Gästedaten endgültig weg.

Auf Windows 11 geprüft: Dienste, Regeln und Programmdateien sind danach weg, die beiden Datenordner bleiben. Der leere Ordner `C:\Program Files\Layerholm` kann liegen bleiben. Du darfst ihn löschen.

**Ältere Variante ohne Installation.** `start-windows.cmd` oder `start-windows.ps1` prüft, ob Node.js 24 oder neuer da ist, und legt die Daten unter `%LOCALAPPDATA%\Layerholm` ab. `-Autostart` startet Layerholm per Aufgabenplanung von Windows mit. Für ein Update ersetzt du den Ordner und startest wieder. Die NAS-Kopie schreibt unter Windows direkt in die Freigabe.

### Sonderfälle Docker und NAS

**Was im Abbild steckt.** `layerholm/Dockerfile` baut auf `node:24-alpine` auf und bringt alles mit (unter anderem `ffmpeg` für Kamerabilder, ClamAV als Virenscanner und die Texterkennung Tesseract). `docker-compose.yml` öffnet Port 3000 und verbindet den Ordner `./data` auf deinem Gerät mit `/data` im Container.

Im Container heißt der Pfad immer `/data`, den Ordner auf deinem Gerät wählst du frei, zum Beispiel `/mnt/user/appdata/layerholm` auf Unraid.

**Ohne eigenen Ordner gehen deine Daten beim nächsten Update verloren.** Die App warnt dann im Startprotokoll und unter *Einstellungen › Speicherplatz*. Die Warnung schaltest du mit `DATA_FOLDER_WARNING=0` ab.

Die Compose-Datei geht aus dem Klon (der Kopie aus GitHub) und aus dem Paket gleich. Gebaut wird im Ordner `layerholm`, wo auch `gateway/` liegt. Beim Start richtet `docker-entrypoint.sh` den Datenordner auf die Benutzer- und Gruppennummer `PUID`/`PGID` ein und startet die App dann ohne Verwalterrechte.

Die Selbstprüfung des Containers (Healthcheck) fragt den eingestellten `PORT` ab und passt damit auch zu `network_mode: host` mit eigenem Port. Podman (eine Alternative zu Docker) wird wie Docker behandelt.

**Synology, QNAP, Unraid, TrueNAS.** Die Kommentare in `docker-compose.yml` beschreiben den Weg für jedes Gerät. Auf Synology heißt er *Container Manager › Projekt › Erstellen*, `PUID`/`PGID` sind meist 1026/100. Der Datenordner `data` muss vorhanden sein. Er ist im Paket, sonst legst du ihn in der File Station an. Hast du schon einen Ordner `daten`, trag `./daten:/data` ein.

**Anderen Port benutzen.** Ändere die linke Zahl in `ports`, zum Beispiel `"3080:3000"`. `network_mode: host` (statt `ports`) brauchst du nur für die automatische Suche nach Bambu-Druckern. Den Port änderst du dann mit `PORT`.

Steht ein Reverse-Proxy (ein Programm, das Anfragen an die App weiterreicht) des NAS davor, trag seine Adresse als vertrauenswürdigen Proxy ein, meist eine Adresse aus dem Docker-Netz (siehe unten).

**Fertiges Abbild.** Bei jeder neuen Version entsteht ein Abbild für Intel/AMD und ARM 64 Bit (`linux/amd64`, `linux/arm64`) unter `ghcr.io/layerholm/layerholm`, mit der Versionsnummer und `latest`. `docker-compose.yml` nennt es als Standard. Zum Bauen aus dem Quellordner bleibt der Abschnitt `build` darin.

**Zugang:** Meldet Docker, dass du keinen Zugriff hast, melde dich mit `docker login ghcr.io` und einem Token (einem Ersatzpasswort von GitHub) an, das `read:packages` erlaubt. Das Laden des fertigen Abbilds ist auf einem Testrechner mit Intel/AMD geprüft, auf ARM und NAS nicht.

**Lizenzen im Abbild.** Die Liste aller enthaltenen Pakete mit Version, Lizenz und Quelltext-Angebot liegt im Abbild unter `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`.

**Beispiel mit HTTPS (verschlüsselte Verbindung).** `docker-compose.https.yml` ergänzt die Compose-Datei um den Webserver Caddy: `docker compose -f docker-compose.yml -f docker-compose.https.yml up -d`. Dafür brauchst du eine Kopie von `Caddyfile.example` mit dem Namen `Caddyfile`.

Caddy bekommt in einem eigenen Netz (172.28.0.0/24) die feste Adresse 172.28.0.2. Diese Adresse trägst du in Layerholm unter *Zugriff von außen* als Reverse-Proxy ein. Die Datei sagt, wie du Netz und Adresse änderst. Das Beispiel ist fürs Heimnetz und fürs VPN. Das Beispiel lässt Port 3000 offen, denn Compose hängt Portlisten an.

**Vorlage für Unraid.** `unraid-template.xml` (Docker › Container hinzufügen): Abbild `ghcr.io/layerholm/layerholm:latest`, Port 3000, Datenordner `/mnt/user/appdata/layerholm` auf `/data`, `TZ`, `PUID` 99, `PGID` 100.

Die Selbstprüfung steht schon im Dockerfile (`/health` alle 60 Sekunden), `docker compose up -d --wait` wartet darauf. **Ungeprüft:** Beide Beispiele liefen noch nicht auf einem echten Docker-Gerät oder Unraid. Tests prüfen nur ihren Aufbau und dass sie zu `docker-compose.yml` passen.

**Achtung bei Zugriff von außen:** Gib Port 3000 des Containers **nie direkt ins Internet frei** (keine Portweiterleitung am Router auf diesen Port).

Hinter dem Portvermittler von Docker (docker-proxy, Docker Desktop, teils auch das NAS) kommen alle Verbindungen von der Adresse von Docker (zum Beispiel `172.17.0.1`), sie sehen also aus wie aus dem Heimnetz. Layerholm erkennt dann nicht, was von außen kommt, und die Sperre für Zugriffe von außen und die Pflicht zum zweiten Anmeldecode (Zwei-Faktor) greifen nicht.

Unter Docker und im Home-Assistant-Add-on kommst du von außen deshalb nur per VPN (eine verschlüsselte Verbindung in dein Heimnetz) an die App. Gib am Router keinen Port auf die App frei, auch nicht über einen Reverse-Proxy. Gäste kommen über den Gast-Zugang. Diese Warnung steht auch in `docker-compose.yml`.

**Vertrauenswürdige Proxys.** Unter *Einstellungen › Konto & Benutzer › Zugriff von außen* trägst du im Feld „Reverse-Proxy auf einem anderen Gerät“ die Adressen ein. Es gelten nur Heimnetz-Adressen, höchstens 10, und ändern kannst du sie nur aus dem Heimnetz. Ein Proxy auf demselben Rechner gilt immer. Skripte nutzen dafür `PUT /api/auth/external` mit `{proxies}`.

Von einem eingetragenen Proxy zählt nur die letzte Adresse, die er als Absender mitschickt (`X-Forwarded-For`). Ohne Eintrag hält die App alles hinter einem fremden Proxy für Heimnetz, und die Sperren für draußen greifen nicht. Die Seite zeigt dir die Adresse, von der sie gerade aufgerufen wurde.

**Container erkennen.** Das Docker-Abbild setzt `LAYERHOLM_CONTAINER` auf `1`. Dann sperrt die App die Einstellung „Erreichbar“: Docker, Podman und das Home-Assistant-Add-on bleiben im Heimnetz, weil der Port von außen auf den Container zeigt. `0` schaltet die Erkennung aus. Ohne die Variable erkennt die App Container selbst.

### Sonderfälle Home Assistant

Das Add-on liegt in `homeassistant/layerholm/`. Die Daten liegen im Speicher des Add-ons (`/data`), die Druckdateien in `/share/layerholm`.

Die Seitenleiste von Home Assistant (Ingress) geht nicht, das Add-on hat einen eigenen Port 3000. Mit der Option `https` kommt zusätzlich HTTPS auf Port 8443 fürs Heimnetz dazu (Zertifikat aus `/ssl`). Von unterwegs erreichst du die App nur per VPN, gib am Router weder 3000 noch 8443 frei.

**Über die Repo-Adresse** (`https://github.com/layerholm/layerholm`) holt Home Assistant das fertige Abbild `ghcr.io/layerholm/layerholm` und baut nichts. Dieser Weg lief in einer Test-VM mit Intel/AMD, auf ARM ist er ungeprüft. **Aus dem Paket** `layerholm-ha-addon.tar.gz` baut Home Assistant das Add-on auf dem Gerät. Wie du beides einrichtest und aktualisierst, steht in `DOCS.md` des Add-ons.

**Zugang zu Home Assistant.** Das Add-on bekommt ihn automatisch. Steckdosen, PV-Anlage, Hygrometer, Rauchmelder und Sensoren gehen dann ohne eigenen Schlüssel, solange unter *Einstellungen › Strom & Steckdosen › Zugänge* nichts eingetragen ist.

**Für Herausgeber neuer Versionen:** `version` in `config.yaml` ist immer der Tag des Abbilds. Zuerst kommt das Abbild mit dem Release-Tag `v<Nummer>`, dann `version` auf `<Nummer>`, nie ein anderes Abbild unter einen vorhandenen Tag.

### Sonderfälle Raspberry Pi

Es gibt kein eigenes Speicherkarten-Abbild mehr. Du schreibst Raspberry Pi OS 64 Bit und führst `sudo bash layerholm/install.sh` aus, oder du nimmst Docker (das Abbild `node:24-alpine` gibt es für ARM64).

### Sonderfälle Linux: Schalter für install.sh

`install.sh` prüft vorab: `apt` (der Paketverwalter von Debian) vorhanden, `systemd` läuft (startet die Dienste), 64 Bit. Sonst kommt eine klare Meldung mit Hinweis auf Docker.

Den Webserver Caddy richtet es nur mit `WITH_PROXY=1` ein. Frühere Installationen mit unserer Einstellungsdatei behalten ihn bei Updates, `NO_PROXY=1` schaltet ihn ab. Ist Port 80 belegt (etwa durch Pi-hole), wird Caddy übersprungen. `NO_SAMBA=1` lässt die Netzwerkfreigabe weg.

`proxmox-install.sh` fragt „Webserver Caddy dazu …?“ (1 = ja, 0 = nein, Vorgabe 0) und reicht die Antwort als `WITH_PROXY` an `install.sh` weiter. Ohne Rückfragen geht `YES=1 WITH_PROXY=1 bash proxmox-install.sh`.
Außerdem gibt es `NO_SAMBA`, `SMB_FORCE`, `NO_CLAMAV`, `NO_OCR`, `WITH_GATEWAY`, `NO_GATEWAY` und `WITH_UPDATE_HELPER` (jeweils 0 oder 1) an `install.sh` weiter, zum Beispiel `WITH_GATEWAY=1 bash proxmox-install.sh`.

### Für alle Wege: Zeitzone

Du stellst sie in der App ein: *Einstellungen › Zeitzone*. Die Wahl liegt in der Datenbank und gilt sofort, ohne Neustart. Ein Update ändert sie nicht.

Danach richten sich der Tag bei Buchungen und Dateinamen, die Nachtsicherung (ab 3 Uhr), die Zeitpläne und die Ruhezeit der Meldungen. Die Uhrzeiten in der Oberfläche zeigt dein Gerät in seiner eigenen Zeitzone.

Die Reihenfolge: Einstellung in der App, dann `TZ_DISPLAY` aus der Umgebung, dann `Europe/Berlin`. Lässt du die Auswahl auf *Automatisch*, gilt `TZ_DISPLAY`. Die Auswahl zeigt, welche Zone gerade gilt. Die Zone des Rechners spielt keine Rolle, auch unter Windows nicht.

- **Windows:** Ein eigener Eintrag `TZ_DISPLAY` in `layerholm-service.xml` geht beim Update verloren, weil das Setup die Datei neu schreibt. Nimm die Einstellung in der App.
- **Docker, Linux, Proxmox:** `TZ_DISPLAY` in `docker-compose.yml` bzw. `/etc/default/layerholm` ist weiter möglich und gilt, solange du in der App nichts wählst. Docker und Linux bleiben ohne Wahl bei `Europe/Berlin`, weil `TZ` dort oft UTC oder leer ist.
- **Home Assistant:** Das Add-on nimmt ohne Wahl in der App und ohne `TZ_DISPLAY` die Zone des Supervisors (des Teils von Home Assistant, der die Add-ons verwaltet).

**Rückweg:** Eine ältere Fassung kennt die Einstellung nicht und rechnet wieder mit `TZ_DISPLAY` oder Berlin. Fehler gibt es dabei nicht. Bis du wieder updatest, bleibt die Wahl in der Datenbank liegen.

### Für Entwickler: Pakete bauen

`node tools/build-packages.mjs` erzeugt `layerholm.tar.gz` und `layerholm-ha-addon.tar.gz`.

## Gast-Zugang (optional, ab Werk aus)

Der Gast-Zugang ist ein zweites, kleines Programm (`gateway/`, eigene Datenbank `gateway.db`, Port 3100 für Gäste, Port 3101 nur für die App). Der Windows-Dienst heißt noch „Layerholm Gast-Pforte“. Gäste melden sich dort mit Einladungslink und Konto an, stellen Druckwünsche und schreiben Nachrichten, ohne je an die App zu kommen.

Der Gast-Zugang ist der einzige Weg für Gäste: Die Benutzerverwaltung der App kennt nur Admin, Werkstatt und Nur ansehen, und eine Gast-Anmeldung direkt an der App gibt es nicht. Du kannst den Gast-Zugang auch nur intern betreiben, zum Beispiel für Familie und Freunde im Heimnetz. Unter Docker und im Home-Assistant-Add-on geht das so nicht: Dort erkennt der Gast-Zugang das Heimnetz nicht (siehe „Innen und außen unter Docker“).

**Docker:** Auch Gäste im eigenen WLAN brauchen HTTPS, und du schaltest *Zugang von außen* ein. **Home-Assistant-Add-on:** Du brauchst einen HTTPS-Proxy, trägst seine Adresse bei der Option `guest_proxy` ein und schaltest *Zugang von außen* ein (Schritte in der Dokumentation des Add-ons).

Zugriff von außen ist eine eigene Entscheidung und braucht HTTPS (siehe unten). Du stellst sie in der App unter *Mehr › Gäste › Zugang von außen* ein: aus (Vorgabe), an mit Zwei-Faktor (6-stelliger Code aus einer Authenticator-App, empfohlen) oder an mit sicherem Passwort. Weniger Schutz bestätigst du ausdrücklich.

Hast du nie etwas gewählt, ändert die App nichts am Gast-Zugang. Die App fragt den Gast-Zugang alle 20 Sekunden ab. Der Gast-Zugang ruft die App nie an.

**Kurz einrichten:**

1. Schalte den Gast-Zugang am Server ein. Such dir deinen Weg:

   | Du hast | So geht’s |
   | --- | --- |
   | **Linux, Proxmox**, neu installiert | `WITH_GATEWAY=1 bash layerholm/install.sh` (Proxmox: `WITH_GATEWAY=1 bash proxmox-install.sh`) |
   | **Linux, Proxmox**, schon installiert | in der Datei `/var/lib/layerholm-gateway/gateway.env` `GATEWAY_ENABLED=0` auf `1` stellen, dann `systemctl enable --now layerholm-gateway`. In einem Befehl: `sed -i 's/^GATEWAY_ENABLED=0/GATEWAY_ENABLED=1/' /var/lib/layerholm-gateway/gateway.env && systemctl enable --now layerholm-gateway` |
   | **Windows** | Setup ausführen und den Haken *Gast-Zugang einrichten* setzen |
   | **Docker** | in `docker-compose.yml` vor `GATEWAY_ENABLED: "1"` und vor `"3100:3100"` das `#` löschen, dann `docker compose up -d` |
   | **Home Assistant** | im Add-on die Option `guest_gateway` einschalten |

2. Schalte in der App unter *Einstellungen › Funktionen* die Funktion *Gast-Zugang* ein.
3. Nur Docker und Add-on: Richte HTTPS ein (Docker: [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md), Add-on: Option `guest_proxy`) und schalte unter *Mehr › Gäste* den *Zugang von außen* ein. Sonst kommt kein Gast herein.
4. Lade unter *Mehr › Gäste* deinen ersten Gast ein.

Zugriff aus dem Internet ist ein eigener Schritt, siehe [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md). Alles Weitere in diesem Kapitel sind Sonderfälle und Einzelheiten für Betreiber. Zwei Wörter darin: **clamd** ist der Virenscanner als Dienst, ein **Proxy** ein Programm, das Anfragen weiterreicht.

**Stand.** Gebaut und mit Attrappen und Testprozessen geprüft: Einladung, Konto, Anmeldung (optional mit Zwei-Faktor-Code), Wünsche, Nachrichten, Dateien, Abholung mit Termin und Foto, Fragenkatalog, Sicherung und Neuaufbau, Auskunft und Löschen über beide Teile.

Auf echten Systemen geprüft: der Windows-Dienst auf Windows 11 (Neuinstallation, Update, Rückweg, Deinstallation), `install.sh` samt Update und Rückweg auf Debian 12 und der Betrieb in Docker auf Debian 12 (Release-Paket und Klon, Update, Rückweg).

Aus dem Internet lief der Gast-Zugang beim Autor mit echten Gästen: FRITZ!Box-Freigabe, Caddy, HTTPS, Handy im Mobilfunk. **Ungeprüft:** Fotos und Dateien von echten Gästen, andere Proxys und ein echter Virenscan mit Testvirus unter Windows und Docker. Probiere den Gast-Zugang mit eigenen Testgästen aus, bevor du echte einlädst.

**Adresse für Gäste.** Die Anmeldeseite des Gast-Zugangs liegt unter `/guest`. Neue Einladungen nennen diese Adresse. Alte Links und Lesezeichen mit `/gast` funktionieren weiter.

### Einrichten: Einzelheiten für Betreiber

Der Gast-Zugang steckt in jedem Paket unter `gateway/` und bleibt ab Werk aus. Er startet nur mit `GATEWAY_ENABLED=1`. In der App schaltest du die Funktion *Gast-Zugang* ein (*Einstellungen › Funktionen*). Die Umgebung der App braucht `GATEWAY_URL` (meist `http://127.0.0.1:3101`) und `GATEWAY_KEY_FILE` (Pfad zu `sync-key.json`). Die Installer tragen beides ein.

- **Linux und Proxmox:** `install.sh` legt den Benutzer `layerholm-gateway`, den Ordner `/var/lib/layerholm-gateway` (Rechte 750), den Dienst `layerholm-gateway` und den Schlüssel an. `gateway.env` schreibt das Skript nur beim ersten Mal.

  Einschalten: `WITH_GATEWAY=1 bash install.sh` bei der Erstinstallation, später `GATEWAY_ENABLED=1` in `/var/lib/layerholm-gateway/gateway.env` (die Zeile steht dort als `GATEWAY_ENABLED=0`) und `systemctl enable --now layerholm-gateway`, dann der Schalter in der Oberfläche.

  Danach verbindet sich die App innerhalb weniger Sekunden mit dem Gast-Zugang. `NO_GATEWAY=1` lässt den Gast-Zugang weg. Mit dem Dienst des Gast-Zugangs startet auch `clamav-freshclam` und lädt die Virensignaturen (rund 300 MB).
- **Update unter Linux:** `install.sh` hält App und Gast-Zugang an, tauscht beide, startet erst den Gast-Zugang, dann die App. Startet der neue Gast-Zugang nicht, rollt das Skript App und Gast-Zugang gemeinsam auf die vorige Fassung zurück und endet mit Rückgabewert 1. Im Ordner `/opt/layerholm.failed` liegt die verworfene Fassung zur Fehlersuche.

  Hat der neue Gast-Zugang seine Datenbank schon auf ein neueres Schema gehoben, startet der vorige Gast-Zugang danach nicht. Die Meldung nennt dann den Weg: `gateway.db` beiseitelegen, Gast-Zugang starten, in der App *Gast-Zugang neu aufbauen*. Dasselbe gilt für `install.sh --rollback`, das den Gast-Zugang jetzt mitprüft und seine Dienstdatei zurücklegt.
- **Gehärteter App-Dienst (Linux, D6).** `install.sh` schreibt den Dienst `layerholm` mit Schutzschaltern von systemd (dem Teil von Linux, der Dienste startet): `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectKernelLogs`, `RestrictSUIDSGID` und `LockPersonality`.

  Schreiben darf der Dienst nur im Datenordner (dort liegt auch der Druckordner mit der Samba-Freigabe), in Ordnern, die du in `/etc/default/layerholm` über `PRINTFILES_DIR` oder `LIBRARY_DIR` umgelegt hast, und unter `/mnt` und `/media` (eingehängte Laufwerke und NAS-Freigaben für Sicherungs- und Belegordner).

  Ein Ziel, das du in der Oberfläche wählst und das woanders liegt, kannst du nicht schreiben: Du bekommst die Meldung „Der Ordner ist für den Dienst schreibgeschützt“. Trag den Ordner dann mit `systemctl edit layerholm` unter `ReadWritePaths` ein und starte den Dienst neu.

  Absichtlich offen bleiben USB, Geräte, Netz und Fähigkeiten: Drucker im LAN, Kamera, USB-Scanner, mDNS und Samba laufen wie vorher. Legst du einen Ordner mit Leerzeichen im Namen an, trägst du ihn selbst unter `ReadWritePaths` ein (`systemctl edit layerholm`).

  Startet die App nach einem Update wegen der Härtung nicht, rollt `install.sh` zurück und legt auch die alte Dienstdatei wieder hin. Prüfen: `systemd-analyze security layerholm`. Der Dienst läuft so auf Debian 12 im Proxmox-Container. Die Ausgabe von `systemd-analyze security` hat noch niemand ausgewertet.
- **Sofortscan (clamd, Linux):** `WITH_CLAMD=1 bash install.sh` installiert `clamav-daemon`. Rechne mit etwa 1 GB Arbeitsspeicher im Ruhezustand. Beim Nachladen der Signaturen steigt der Bedarf kurz auf bis zu 2 GB, weil clamd alte und neue Datenbank zugleich hält.

  Hat das Gerät weniger als rund 3,5 GB, setzt `install.sh` `ConcurrentDatabaseReload no`: clamd lädt dann nacheinander nach und scannt dabei kurz nicht. Ein Proxmox-Container mit 2 GB Arbeitsspeicher reicht für App und Gast-Zugang (zusammen rund 170 MB).

  `proxmox-install.sh` fragt nach clamd: mit „ja“ legt es den Container mit 3072 MB Arbeitsspeicher und 1024 MB Swap an, sonst mit 2048 MB und 512 MB (nicht auf einem echten Proxmox geprüft). Ohne clamd läuft der Gast-Zugang weiter, die App prüft jede Datei trotzdem selbst.

  Ist `GATEWAY_CLAMD` eingetragen, ist `GATEWAY_CLAMD_STRICT` ab Werk an: Der Gast-Zugang lehnt dann mit einem klaren Text jede Datei ab, die clamd nicht prüfen kann, weil sie über der Grenze von clamd liegt (`StreamMaxLength`, `install.sh` hebt sie auf mindestens 60 MB) oder weil clamd nicht antwortet.

  Die Gäste müssen es später noch einmal versuchen, und es geht keine Datei ungeprüft durch. `GATEWAY_CLAMD_STRICT=0` schaltet die Strenge aus. Ob der Sofortscan an ist, steht am Ende von `install.sh` (*Sofortscan des Gast-Zugangs: an/aus*) und im Selbsttest des Gast-Zugangs als Wert `clamd` (aus, an, streng).
- **Docker und Home-Assistant-Add-on:** Der Gast-Zugang läuft als zweiter Prozess im selben Container, unter dem Benutzer `gateway` (vorher `pforte`, gleiche Nummer 10100), in `/data/gateway` (Rechte 700, früher `/data/pforte`; der Entrypoint benennt ihn beim Start um).

  Docker schaltest du mit `GATEWAY_ENABLED=1` ein, das Add-on mit der Option `guest_gateway` (vorher `gast_pforte`). Den Port 3100 gibst du in `docker-compose.yml` bzw. im Netzwerk-Reiter des Add-ons frei. Ein zweiter Container nur für den Gast-Zugang (`GATEWAY_ONLY=1`) steht als auskommentiertes Beispiel in `docker-compose.yml`.

  **Docker und das Add-on starten kein clamd.** Der Gast-Zugang scannt dort nie sofort, nur die App prüft jede Datei danach.

  Der Druckeingang (Drucke, Warteschlange und Bibliothek unter `share/layerholm` bzw. `/data/printfiles`, früher `/data/druckdateien`) ist ab Werk für alle beschreibbar (Modus 777), damit Samba und der HA-Share hineinschreiben können.

  Dann kann auch der Prozess des Gast-Zugangs dort schreiben, und beim Start steht eine Warnung im Protokoll. Willst du das sperren, setzt du unter Docker `PRINTFILES_PRIVATE=1` und im Add-on die Option `printfiles_private` („Druckordner privat“, früher `druckordner_privat`, ab Werk aus).

  Der Eingang wird dann 770: Nur die App schreibt dort, Samba und der HA-Share kommen nicht mehr hinein. Die Einstellung sperrt alle drei Ordner, auch wenn der Gast-Zugang aus ist.
- **Innen und außen unter Docker (D4).** Hinter dem Portvermittler von Docker kommen alle Verbindungen scheinbar von einer Adresse im Docker-Netz. Der Gast-Zugang kann dort nicht unterscheiden, ob ein Gast im Heimnetz sitzt oder aus dem Internet kommt.

  Darum zählt unter Docker und im Add-on jeder Gast ab Werk als **außen**: HTTPS-Pflicht und die strengeren Regeln für Gäste von außen gelten für alle.

  Als **innen** zählen nur Netze, die du in `GATEWAY_INNER_NETWORKS` einträgst: Adressen oder Netze mit Präfix, durch Komma getrennt, zum Beispiel `192.168.178.0/24` (siehe `docker-compose.yml`). Das nützt nur, wenn Gäste den Gast-Zugang mit ihrer echten Adresse erreichen, etwa mit `network_mode: host`.

  Das Add-on bietet dafür keine Option.

  Solange du kein Netz einträgst, kommt unter Docker mit den Vorgaben kein Gast herein. Auch Gäste im eigenen WLAN brauchen HTTPS, also einen Proxy vor Port 3100 samt `GATEWAY_PROXY=1` ([`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md)), und du schaltest in der App *Mehr › Gäste › Zugang von außen* ein. Die Gäste-Seite sagt das auch.

  Im Add-on trägst du den Proxy bei der Option `guest_proxy` ein, mit einzelnen Adressen. Netze als innen lassen sich dort nicht eintragen. Unter Linux/Proxmox und Windows ändert sich nichts, solange die Variable leer ist: Dort sieht der Gast-Zugang die echte Quelladresse, und eine private Adresse zählt als innen.

  Trägst du dort Netze ein, zählen nur noch diese als innen.
- **Home Assistant, Ausfall:** Stürzt die App ab, beendet der Container auch den Gast-Zugang. Der Supervisor startet das Add-on nur neu, wenn du auf der Add-on-Seite den Schalter *Watchdog* einschaltest. Tu das als Erstes.
- **Windows:** Im Setup wählst du die Aufgabe *Gast-Zugang einrichten*.

  Sie legt den Dienst `LayerholmGateway` mit dem virtuellen Konto `NT SERVICE\LayerholmGateway`, den Ordner `C:\ProgramData\Layerholm-Gateway` (bis 15.12.2026 `Layerholm-Pforte`; ein Update benennt ihn um, der Rückweg benennt ihn zurück; nur Administratoren, SYSTEM und das Dienstkonto) und eine Firewall-Regel für Port 3100 im privaten Netz an.

  Der Datenordner der App verbietet dem Dienstkonto jeden Zugriff. Unter Windows gibt es keinen Sofortscan. Auf Windows 11 geprüft: Neuinstallation mit Gast-Zugang, Einladung, Gast-Anmeldung, Druckwunsch, Update, Rückweg und Deinstallation. Ungeprüft bleiben der Zugang von außen und echte Handys.
- **Trennung prüfen:** Layerholm prüft, ob der Gast-Zugang die Daten der App lesen kann (Linux, Proxmox und Raspberry Pi bei jeder Installation und jedem Update, Docker und Add-on bei jedem Start), auch die Kopie für die Home-Assistant-Sicherung (`ha-backup.db`). Das Ergebnis steht unter *Gäste*.

  Bei `lesbar` zeigt die App eine Warnung. Bei `unbekannt` (Windows, Gast-Zugang im eigenen Container oder Prüfung als root) stelle selbst sicher, dass der Gast-Zugang die Daten der App nicht lesen kann. Der Selbsttest des Gast-Zugangs meldet der App außerdem den Stand des Sofortscans (`clamd`: aus, an oder streng).
- **HTTPS:** `gateway/gateway-https.sh <Domain>` richtet auf Linux Caddy vor Port 3100 ein. Gib im Router nur 443 frei, nie 3100 oder 3101. Ändert sich die Domain, trage sie selbst im Caddyfile ein. `gateway-https.sh` nennt dir die Datei. Die Anleitung mit Proxy-Protokollen, DynDNS und Zertifikatsprotokollen: [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md).
- **Sicherheit:** Der Gast-Zugang lehnt Anfragen von außen ohne HTTPS selbst ab (403). Er sendet `Strict-Transport-Security` (sagt dem Browser: nur noch verschlüsselt) und setzt das Sitzungs-Cookie mit dem Präfix `__Host-` nur, wenn die Verbindung HTTPS ist: direkt oder über einen vertrauenswürdigen Proxy, der `X-Forwarded-Proto: https` meldet.

  Ein API-Schlüssel der App kann Gästen des Gast-Zugangs keine Nachrichten schicken und keine Wünsche von Gästen löschen (403); Lesen geht, ohne Namen.

  Hinter einem Proxy auf einem anderen Gerät trägst du dessen Adresse in `GATEWAY_PROXY_ADDRESSES` ein, sonst bekommen alle Gäste von außen 403. Der Dienst `layerholm` der App ist unter Linux gehärtet (siehe Punkt „Gehärteter App-Dienst“).

  Weitere Variablen: [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

### Gäste einladen

Gäste lädst du nur über den Gast-Zugang ein.

Ohne verbundenen Gast-Zugang steht nirgends *Gast einladen*; die Seite *Gäste* erklärt dann je Installationsart, wie du den Gast-Zugang einschaltest (Linux: `GATEWAY_ENABLED=1` in `gateway.env` und `systemctl enable --now layerholm-gateway`, Windows: Setup-Aufgabe *Gast-Zugang einrichten*, Docker: `GATEWAY_ENABLED=1`, Home-Assistant-Add-on: Option `guest_gateway` (vorher `gast_pforte`)) und dass er auch nur intern laufen darf.

Der Einrichtungs-Assistent fragt bei der Nutzungsart nur, ob Gäste nur im Heimnetz oder auch von außen (über einen HTTPS-Proxy) kommen sollen. Unter Docker und im Add-on sagt er dazu, dass der Gast-Zugang das Heimnetz nicht erkennt. Ist der Gast-Zugang aktiv, führt der Einladungsweg über die Seite *Gäste* (*Mehr › Gäste*, nur für Admins, mit eingeschalteter Funktion). Oben steht *Gast einladen*.

Du gibst einen Namen an, wählst die Gültigkeit des Links (1, 3, 7, 14 oder 30 Tage) und ob das Konto nach einer Frist abläuft oder dauerhaft bleibt. Die Kontodauer zählt ab dem Einlösen des Links, nicht ab der Einladung: Ein Konto läuft frühestens ab dem Einlösen ab, auch wenn der Gast den Link erst am letzten Tag benutzt.

Eine Frist von n Tagen sind n mal 24 Stunden: Über die Zeitumstellung endet das Konto eine Stunde früher oder später als die Uhr an der Wand, und das angezeigte Datum kann um einen Tag danebenliegen. Die App zeigt den vollen Link einmal an. Du kopierst ihn, teilst ihn oder schickst ihn über WhatsApp.

Fehlt die Adresse, unter der Gäste den Gast-Zugang erreichen (zum Beispiel `https://gast.example.de`, ohne Pfad), fragt die App sie an dieser Stelle ab, statt einen halben Link zu zeigen.

Die Seite hat drei Reiter: *Gäste*, *Fristen und Löschungen* und (mit dem Katalog-Editor) *Materialberatung*. Die Liste zeigt jeden Gast mit Zustand (eingeladen, aktiv, gesperrt, Löschung ausstehend, abgelaufen) und den Knöpfen Sperren, Freigeben, Verlängern, Dauerhaft oder *Auf 30 Tage befristen* und Löschen.

Sperren und Löschen gehen auch, wenn der Gast-Zugang gerade nicht antwortet: Die App merkt beides vor, zeigt es in der Liste und holt es nach. Bis dahin kann sich der Gast im Gast-Zugang noch anmelden. Eine vorgemerkte Sperre nimmst du mit *Freigeben* zurück, solange die App sie noch nicht zu senden versucht hat.

Alles andere (Verlängern, Freigeben, Dauerhaft, Befristen, neuer Link, Zugang zurücksetzen) geht nur, solange der Gast-Zugang antwortet.

### Gast-Zugang neu aufbauen und Schlüssel erneuern

- **Gast-Zugang neu aufbauen:** Reiter *Fristen und Löschungen*. Nach dem Zurückspielen einer Sicherung (auch beim Umzug) oder wenn der Gast-Zugang neu aufgesetzt wurde oder seine Daten auf einem älteren Stand sind, baut die App ihn aus ihren eigenen Daten neu auf, von selbst (abschaltbar) oder mit *Gast-Zugang neu aufbauen*.

  Die App legt fehlende Konten an, schickt Wünsche, Verlauf, Abholung, Termin und Foto zurück und beachtet die Löschliste. Gelöschte Gäste kommen nie zurück. Ein Konto, das der Gast-Zugang noch hat, bleibt unverändert, sein neueres Passwort gewinnt.

  Gäste, die ihr Konto nie geändert haben und deren Kapsel fehlt, brauchen nach einem Totalverlust eine neue Einladung. Die Datenbank des Gast-Zugangs ist von den Sicherungen ausgenommen (im Add-on per `backup_exclude`).
- **Schlüssel des Gast-Zugangs erneuern** (zum Beispiel nach einem Verdacht, dass er abgeflossen ist). Einen Knopf dafür gibt es noch nicht. Von Hand, als root:
  1. `systemctl stop layerholm-gateway layerholm`
  2. `rm /var/lib/layerholm-gateway/sync-key.json`
  3. `runuser -u layerholm-gateway -- env GATEWAY_DATA_DIR=/var/lib/layerholm-gateway node /opt/layerholm/gateway/server.js --create-key`
  4. `install -m 600 -o layerholm -g layerholm /var/lib/layerholm-gateway/sync-key.json /var/lib/layerholm/gateway-key.json`
  5. `systemctl start layerholm-gateway layerholm`

  Unter Docker und im Add-on löschst du `sync-key.json` im Ordner `gateway` des Datenordners (bei einer eingehängten alten Installation heißt er noch `pforte`), startest den Container neu und der Entrypoint legt Schlüssel und Kopie neu an. Die erste Abfrage nach dem Tausch holt alles nach, es geht nichts verloren. `--create-key` überschreibt nie einen vorhandenen Schlüssel.

### Wünsche, Nachrichten, Dateien, Abholung

- **Wünsche:** Ein Gast stellt in vier Schritten einen Wunsch (mit Fragen zu Einsatz und Material und einem Vorschlag), schreibt Nachrichten und sieht den Stand samt „Teile gedruckt: n von m“. Die App holt den Wunsch ab und legt ihn unter *Wünsche* als Wunsch dieses Gasts an.

  Fragst du zurück, nimmst du an oder druckst du, sieht der Gast den neuen Stand. Ändert der Gast Felder, bevor du annimmst, kommen die Änderungen an. Neue Wünsche aus dem Gast-Zugang stehen in der App immer auf *neu*: Den Stand bestimmt die Werkstatt, nie der Gast-Zugang. Hast du einen Wunsch schon angenommen, gilt die Fassung der App.

  Kommt danach noch eine Änderung des Gasts, übernimmt die App sie nicht, der Gast sieht weiter die Fassung der App und bekommt eine Nachricht dazu, und du siehst am Wunsch einen Hinweis. Löschst du einen Wunsch, löscht die App ihn auch im Gast-Zugang.

  Material und Farbe zur Auswahl liest die App aus deinem Lager (ohne leere Rollen, Muster und Mengen). Aktualisiere Gast-Zugang und App am besten zusammen.
- **Fotos der Gäste (ab Werk aus):** Gäste hängen Fotos an Wunsch und Nachrichten (JPEG, PNG, WebP). Du schaltest sie in der App unter *Einstellungen › Funktionen* ein. Der Gast-Zugang entfernt Standort und Kameradaten und prüft jedes Foto mit clamd (`GATEWAY_CLAMD`); ohne erreichbaren Scanner nimmt er nichts an, außer du setzt `GATEWAY_IMAGE_SCAN=0`. Grenzen: `GATEWAY_IMAGE_MAX_MB` (6) und `GATEWAY_IMAGES_PER_WISH` (6).
- **Dateien (ab Werk aus):** Gäste hängen an einen Wunsch eine 3MF- oder STL-Datei (Vorgabe höchstens 50 MB je Datei über `GATEWAY_FILE_MAX_MB`, 3 Dateien und 150 MB je Tag). Mit Sofortscan im strengen Modus gilt die kleinere der beiden Grenzen: Der Scan prüft höchstens `GATEWAY_CLAMD_MAX_MB` (ab Werk 25).

  Für bis zu 50 MB setzt du `GATEWAY_CLAMD_MAX_MB=50`; `install.sh` hebt `StreamMaxLength` und `MaxFileSize` dafür auf 60M und setzt `AlertExceedsMax yes`, damit ein zu großes Archiv als Fund gilt statt als sauber.

  Lädt clamd gerade Signaturen nach (auf Geräten unter etwa 3,5 GB sperrt das rund 40 Sekunden), wartet ein Upload bis zu zwei Minuten, danach meldet der Gast-Zugang „Die Virenprüfung ist gerade nicht möglich. Versuche es später noch einmal.“.

  Zum Einschalten setzt du `GATEWAY_FILES=1` und schaltest die Funktion *Gast-Zugang: Modelle der Gäste* ein. Mit `GATEWAY_CLAMD` scannt der Gast-Zugang sofort, die App prüft danach jede Datei noch einmal. Der Gast sieht „wird geprüft“, „geprüft“ oder „abgelehnt“.

  Ein Upload ohne Absenden verschwindet nach 24 Stunden, eine nicht abgeholte Datei nach 7 Tagen. Ist die Platte des Gast-Zugangs voll, antwortet er mit 507 und dem Hinweis, dass kein Platz da ist.
- **Abholung, Termin, Foto (ab Werk aus):** *Gast-Zugang: Abholung* einschalten. Bei einem gedruckten Wunsch erscheint *Abholung* mit dem Haken „abholbereit“, einem Hinweis (bis 200 Zeichen), einem Terminvorschlag und dem Foto vom fertigen Druck.

  Der Gast sieht den Hinweis und den Tag, schlägt selbst einen Termin vor oder sagt deinem Vorschlag zu. Das Foto sieht nur der Gast, dem der Wunsch gehört. Der Gast-Zugang schreibt das Bild neu und entfernt Ortsangaben. Erlaubt sind JPEG und PNG.
- **Fragenkatalog (ab Werk aus):** *Gast-Zugang: Katalog-Editor* einschalten. Im Reiter *Materialberatung* bearbeitest du Fragen und Gewichtung und probierst sie in der Vorschau aus. Jedes Speichern erhöht die Version, ein Wunsch behält die Version, mit der er entstand. *Vorgabe wiederherstellen* holt den Ausgangskatalog zurück.
- **Protokollversion:** Gast-Zugang und App verstehen die neueste Protokollversion und die zwei davor. So klappt ein Update auch in zwei Schritten. Passen die Versionen nicht, holt die App nichts ab und zeigt „Gast-Zugang und App haben unterschiedliche Versionen. Beide aktualisieren“.

  Läuft der Gast-Zugang in einem eigenen Container, aktualisiere beide zusammen und starte beide neu, ohne den Fehlerzähler zu erhöhen. Welche Nummer gerade gilt, steht in `layerholm/shared/protocol.js`, nicht in dieser Anleitung.

### Ausfall und Alarm

Antwortet der Gast-Zugang länger als 10 Minuten nicht, schickt die App eine Meldung (Meldungsart *Gast-Zugang seit über 10 Minuten nicht erreichbar (und wieder erreichbar)*, unter *Einstellungen › Benachrichtigungen & E-Mail* einzeln abschaltbar, Vorgabe an) und schreibt einen Eintrag ins Ereignisprotokoll.

Kommt der Gast-Zugang zurück, folgt eine Entwarnung. Die Meldung nennt keine Namen. Gäste merken den Ausfall sofort, du sonst erst auf der Seite *Gäste*.

### Fristen und Löschen

- **Fristen** (Reiter *Fristen und Löschungen*; der Gast-Zugang rechnet Fristen und Termine in der Zeitzone der App (Einstellungen › Zeitzone, ab Werk Europe/Berlin); die App sendet sie mit den Einstellungen, fehlt sie, gilt Europe/Berlin): Abgelaufene Gast-Konten und unbenutzte Einladungen löscht der Gast-Zugang 30 Tage nach Ablauf, IP-Einträge nach 7 Tagen, abgeschlossene Wünsche samt Nachrichten 30 Tage nach Abschluss.

  Die Fristen sind einstellbar (`gateway_delete_days` 1 bis 3650, `gateway_ip_days`). Die App sendet sie nach jeder Änderung und nach jedem Neuaufbau.
- **Gäste verwalten.** Sperren, Entsperren, Verlängern, Dauerhaft und Löschen gibt es nur auf der Seite *Gäste*; *Konto & Benutzer* zeigt Gäste nicht. Ist der Gast-Zugang nicht erreichbar, zeigt die Seite nur *Sperren*, *Freigeben* für eine noch nicht gesendete Sperre und *Löschen*.

  Rolle, Passwort und Zwei-Faktor eines Gasts ändert nur der Gast-Zugang. Ein Gast, der gerade erst eingelöst hat, lässt sich bis zum nächsten Abholen (bis 20 Sekunden) noch nicht sperren; die App sagt dann, du sollst es gleich noch einmal versuchen.
- **Gäste sind auch Kunden.** Ab Werk ist der Gast-Zugang für Freunde gedacht. Unter *Einstellungen › Drucken für andere* schaltest du *Gäste sind auch Kunden (geschäftlich)* ein, dann trägst du Impressum und Datenschutzerklärung ein (Beispieltexte mit Platzhaltern, keine Rechtsberatung, lass sie prüfen).

  Der Gast-Zugang zeigt sie unter `/imprint` und `/privacy-statement` mit Links unter der Anmeldung. Wer den Gast-Zugang betreibt, ist selbst verantwortlich ([docs/legal/DISCLAIMER.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md)).
- **Fristen.** Ein Konto im Gast-Zugang gilt für die gewählte Dauer ab dem Einlösen, der Gast-Zugang löscht es 30 Tage nach Ablauf (Einstellung Löschfrist des Gast-Zugangs). Beim Update entfernt die App alte App-Gäste aus früheren Fassungen. Ihre Wünsche löscht die App dabei, auch die angenommenen. Die Meldung an den Admin und das Löschprotokoll nennen beide Zahlen.
- **Zurückspielen und Gast-Zugang.** Ein Zurückspielen lässt die Liste der Gäste, Warteschlangen und Löschprotokoll unangetastet. Der Neuaufbau trägt Gäste, die in der Liste fehlen, aus den Kapseln (den gespeicherten Paketen der Gäste) nach.
- **Der Gast-Zugang darf nie mehr erlauben als die App.** Kommt der Datenordner des Gast-Zugangs auf einen älteren Stand zurück (Sicherung, Snapshot, Kopie), vergleicht die App ihn mit ihrer Liste: nach ihrem Start, nach einer Unterbrechung, bei einer neuen Datenbank, beim Neuaufbau und sonst alle fünf Minuten. Sie sperrt, befristet und löscht im Gast-Zugang, was in der App schon so ist, schließt alte Einladungs- und Reset-Links und stellt den Zugang von außen wieder so streng ein wie gewählt. Jeder Eingriff steht mit der Nummer des Kontos im Ereignisprotokoll. Lockerer macht die App nichts, und Konten, die sie nicht kennt, lässt sie in Ruhe. Ein Gast-Zugang älterer Fassung zeigt nur seine Konten, dort bleiben Links und Zugang unverglichen.

  Nicht zurückholen kann die App, was nur im Gast-Zugang stand: Hat ein Gast sein Passwort oder seinen zweiten Faktor geändert, gilt nach dem Zurückspielen wieder das alte, und eine dadurch beendete Sitzung lebt bis zu ihrem Ablauf weiter. Geht es um ein Passwort, das jemand kennt, sperre den Gast oder setze seinen Zugang zurück.
- **Neuaufbau und Selbstlöschung (bekannte Lücke).** Löscht ein Gast sein Konto, und die Datenbank des Gast-Zugangs geht verloren, bevor die App das Ereignis abgeholt hat, taucht das Konto beim Neuaufbau wieder auf, weil das Ereignis nur in der verlorenen Datenbank stand. Das Fenster ist klein. Der Gast löscht dann erneut; die Löschliste hält das Konto in der App weg.
- **Docker.** Hinter dem Portproxy von Docker sieht der Gast-Zugang alle Gäste mit derselben Adresse. Die Bremse je Adresse (20 Fehlversuche) trifft dann alle Gäste zugleich. Trage `GATEWAY_INNER_NETWORKS` ein (mit `network_mode: host`), oder setze einen Proxy davor und trage ihn in `GATEWAY_PROXY_ADDRESSES` ein, damit der Gast-Zugang die echte Adresse liest.
- **Journal** (Zwischendatei der Datenbank). Nach Gast-Löschungen und alle sechs Stunden leeren App und Gast-Zugang das Journal ihrer Datenbank. Reste in freien Blöcken der Platte bleiben; dagegen hilft nur eine verschlüsselte Platte.
- **Selbstlöschung durch den Gast:** Der Gast-Zugang löscht Konto, Sitzungen, Wünsche, Nachrichten, Dateien und IP-Einträge sofort. Die App löscht danach bei sich Nachrichten, Links, Fotos und Dateien des Gasts sowie alle seine Wünsche, auch die angenommenen, und die noch offenen Einträge in der Warteschlange.

  Deine Projekte, fertigen Drucke, Kosten und der Rollenverbrauch bleiben ohne seinen Namen. Die App trägt den Gast in die **Löschliste** ein, damit ihn ein Zurückspielen einer Sicherung nicht zurückbringt.

  Sobald die App das Ereignis zur Löschung quittiert hat, entfernt der Gast-Zugang den Klarnamen daraus und leert sofort sein Journal, damit er auch nicht mehr in `gateway.db` steht. Das Ereignis selbst bleibt bis 30 Tage nach seiner Erzeugung liegen, aber ohne Namen.

  Zum Schutz gegen einen übernommenen Gast-Zugang löscht die App nur bekannte Gast-Konten und höchstens 3 je Stunde. Jede weitere Selbstlöschung kommt in eine Warteschlange und wird in der nächsten freien Stunde abgearbeitet. Nichts verfällt, und der Text für den Gast stimmt.

  Die App schreibt jeden Fall ins Ereignisprotokoll und ins Löschprotokoll (Zeit, Zähler je Teil, keine Namen, ein Jahr). Der Schalter `gateway_guest_delete` (Vorgabe an) schaltet das ab. Dann fasst die App ihre Daten nicht an, und der Gast-Zugang sagt dem Gast, dass nur sein Konto dort gelöscht wird.
- **Abgelaufenes Konto:** Löscht der Gast-Zugang ein abgelaufenes Konto, löscht die App ihren Teil auf demselben Weg wie bei einer Löschung durch den Admin (Löschliste, Löschprotokoll).
- **Löschen durch den Admin:** Zuerst löscht der Gast-Zugang (mit Zählern), dann die App, dann kommt der Eintrag in die Löschliste. Ist der Gast-Zugang nicht erreichbar, bleibt der Befehl in der Warteschlange, der Gast steht als *Löschung ausstehend* in der Liste, und jeder Abgleich versucht es erneut. Bis der Gast-Zugang antwortet, ist das Konto dort noch nicht gesperrt. Abschalten: Einstellung `gateway_delete_queue` auf 0.
- **Auskunft:** Die Auskunft für einen Gast nennt je Datenart, wo sie liegt (App, Gast-Zugang oder beide). Sie enthält den Teil des Gast-Zugangs ohne Prüfwerte und Geheimnisse, Zeiten als Datum und Uhrzeit. Ist der Gast-Zugang nicht erreichbar, steht ein Hinweis darin, und die App holt den Teil nach.
- **Sicherungen und Protokolle:** Alte Sicherungen enthalten gelöschte Gäste bis zum Ende ihrer Aufbewahrung (Vorgabe: 7 tägliche, 4 wöchentliche, 12 monatliche Stände, also rund 13 Monate; dazu die NAS-Kopie und „Stand vorher“). Das Protokoll der App nennt Kontonamen bei Anmeldungen bis zu 90 Tage.

  Docker, Windows und Journal rollen ihre Konsolenprotokolle nach Größe, nicht nach Zeit. Die Löschliste speichert nur eine Nummer und einen gesalzenen (mit Zufallszusatz erzeugten) Prüfwert, nie den Namen. Jeder Gast steht nur einmal darin.
- **Kapseln:** Die App legt die Konto-Kapseln (Passwort-Prüfwert, Zwei-Faktor-Geheimnis) verschlüsselt in `gateway-capsules.json` ab, den Schlüssel in `gateway-capsule.key`. Beide liegen im selben Ordner. Mit `GATEWAY_CAPSULE_KEY_FILE` legst du den Schlüssel anderswohin. Die Kapseln stehen nur in verschlüsselten Sicherungspaketen.

  Richte darum das Sicherungs-Passwort ein, wenn du den Gast-Zugang nutzt. Gehen Gast-Zugang und App verloren und es gibt nur Sicherungen ohne Passwort, brauchen alle Gäste eine neue Einladung. Beiseitegelegte defekte Dateien (`gateway.db.broken-…`, `gateway-capsules.json.broken-…`) enthalten Gastdaten. Je drei bleiben liegen.

  Lösche sie von Hand, wenn du sie nicht mehr brauchst.
- **Datenschutzhinweis:** Der Gast-Zugang zeigt Gästen einen vollständigen Hinweis (Verantwortliche Stelle, gespeicherte Daten, Fristen, Rechte) auf den Gast-Seiten. Name und Kontakt der Werkstatt trägst du unter *Einstellungen › Drucken für andere* ein. Trage den Kontakt ein, bevor du Gäste einlädst.

  Welche Daten App und Gast-Zugang halten, listet die Vorlage [`docs/legal/PROCESSING-RECORD.md`](https://github.com/layerholm/layerholm/blob/main/docs/legal/PROCESSING-RECORD.md) (keine Rechtsberatung).

### Fehlersuche

Der Gast-Zugang schreibt eine Zeile je Vorgang in die Ausgabe (Journal, `docker logs`, Add-on-Protokoll): Anmeldungen (`login_ok`, `login_failed`, `login_blocked`), Befehle der App (`command`), Sperren der Bremse (`throttle_hit`), Scanfehler (`scan_error`), abgelehnte Sync-Anfragen (`sync_rejected`) und jeden Stand, den die App setzt (`state_set` mit Nummer des Wunschs, Stand und Revision, `state_rejected` mit dem Status).

Die Zeilen enthalten weder Namen noch Texte. Die App schreibt jeden gesendeten Stand (Stufe Info), abgelehnte Stände (der Gast sieht dann den alten Stand weiter), gelöste Wunschverbindungen und Foto-Fehler ins Ereignisprotokoll. Hat der Gast-Zugang den Stand von Wünschen abgelehnt, steht das als Hinweis oben auf der Seite *Gäste*.

Mehr dazu in [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway), Punkt „Troubleshooting the gateway“.

Aufbau und Variablen: [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

## Konten und Einrichtungscode

- **Einrichtungscode:** Solange es kein Konto gibt, legt die App beim Start einen Code an (`XXXX-XXXX-XXXX`, Datei `setup-code.txt` im Datenordner, Modus 0600; unter Windows nur Administratoren, SYSTEM und der Dienst). Der Browser fragt ihn als ersten Schritt.

  Ohne Code geben das erste Konto, *Daten einspielen*, die Sicherungen vom NAS und von diesem Gerät sowie die Home-Assistant-Kopie die Antwort 403. Acht falsche Codes sperren die Eingabe auf diesem Gerät für zehn Minuten. Der Code bleibt über Neustarts gleich und verschwindet mit dem ersten Konto.

  Wo du ihn findest: Linux und Proxmox am Ende von `install.sh` oder mit `cat /var/lib/layerholm/setup-code.txt`; Windows auf der letzten Seite des Setups, im Startmenü bei **Layerholm Einrichtungscode** oder in `setup-code.txt` im Datenordner; Docker mit `docker logs <Container>`; Home Assistant im Reiter *Protokoll*.

  Abschalten für automatische Einrichtung und Tests: `LAYERHOLM_SETUP_CODE=0` (in `/etc/default/layerholm`, in der Umgebung des Containers oder unter Windows als Systemvariable). Nach `--reset-password` zeigt der Befehl unter Linux und Docker den neuen Code an. Unter Windows legt Layerholm ihn beim nächsten Start an.

- **Passwort vergessen und kein Admin mehr da**, im Container:
  ```
  set -a; . /etc/default/layerholm; set +a
  runuser -u layerholm -- node /opt/layerholm/server.js --reset-password
  ```
  Der Befehl löscht nur die Konten, keine Daten, und zeigt den neuen Einrichtungscode. API-Schlüssel gelten danach weiter. Willst du sie widerrufen, hänge `--revoke-api-keys` an. Öffne danach die App, gib den Code ein und leg ein neues Admin-Konto an.

- **Fehler melden / Wunsch äußern:** über den Käfer oben auf jeder Seite, unter *Mehr › Problem melden* oder unten in der Hilfe. Die App zeigt einen fertigen Text mit Version, System und Kurzdiagnose, ohne Adressen, Namen und Schlüssel. Du ergänzt deine Beschreibung. Du schickst den Text über GitHub oder per E-Mail an layerholm@gmail.com. Auf GitHub ist er öffentlich. Per E-Mail sieht der Entwickler deine Mailadresse. Beim Lesen hilft ihm die KI Claude von Anthropic. Die App selbst sendet nichts. Die Adressen kommen aus `package.json` (`repository`, `bugs.email`) oder aus den Umgebungsvariablen `LAYERHOLM_REPO` und `LAYERHOLM_REPORT_MAIL`. Bis zu fünf Bilder nimmst du dazu. Sie bleiben in deinem Browser, du speicherst oder teilst sie selbst.

## Lizenz, Name, Veröffentlichung

- **Lizenz:** AGPL-3.0-only mit Zusatzbedingungen nach § 7, bis v2026.12.29 MIT. Dateien `LICENSE` und `NOTICE`, im Repo-Wurzelordner, gleichlautend in `layerholm/` und als Kopie in `layerholm/gateway/public/` (der Gast-Zugang darf nur seinen Ordner lesen); alle gleich halten. Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten. Verkaufen ist erlaubt, unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht. Ohne Gewähr. In der App unten in Einstellungen und Hilfe verlinkt (`/license`, `/notice`, `/third-party`), dazu „Quellcode“. Wer eine geänderte Fassung anbietet, trägt seine Quellcode-Adresse in `layerholm/public/source-link.js` und `layerholm/gateway/public/guest-head.js` ein.
- **Fremde Inhalte und Marken:** `THIRD-PARTY.md` (jsQR, im Windows-Paket Node.js und WinSW, SpoolmanDB, TigerTag-Datenbank, Bambu-Meldungstexte, Shopseiten, genutzte Dienste, Markenhinweis) und [docs/legal/LICENSES.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/LICENSES.md) (vollständiges Inventar).
