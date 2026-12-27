# Layerholm – Installation, Update und Betrieb

Was hier steht: wie du Layerholm installierst, aktualisierst, auf die vorige Version zurückgehst und entfernst. Die Wege: Windows, Linux und Proxmox, Docker und NAS, Home Assistant, Raspberry Pi. Danach folgen die Sonderfälle, die Gast-Pforte für Betreiber und am Ende der Umstieg von älteren Fassungen.

Was woanders steht: die Bedienung im Handbuch (Hefte unter `booklets/` und in der Hilfe der App), die Sicherheit in `SECURITY.md`, die Entwicklung in `CONTRIBUTING.md`.

Layerholm ist eine kleine Web-App rund um den 3D-Druck (eine Seite, die du im Browser öffnest): Filament, Hotends und Düsen, Drucker, Drucke, Kosten, Einkaufs- und Wunschzettel.

> Mit Bildern findest du den Start im Heft „Schnellstart“, [`public/schnellstart.pdf`](public/schnellstart.pdf). Ausführlich steht er im Heft „Installation und Einrichtung“ (Installieren in Kapitel 2; Systemanforderungen in Kapitel 1).

---

## Kurz: dein Weg in wenigen Schritten

Such dir deinen Weg aus. Sonderfälle stehen weiter unten. Die Dateien (`Layerholm-Setup.exe`, `layerholm.tar.gz`, `proxmox-install.sh`, `layerholm-ha-addon.tar.gz`) lädst du auf der [Release-Seite](https://github.com/layerholm/layerholm/releases/latest) herunter.

Zwei Wörter vorweg: Ein **Dienst** ist ein Programm, das im Hintergrund läuft und mit dem Rechner startet. Der **Einrichtungscode** ist ein einmaliger Code, mit dem du das erste Konto anlegst. Er verhindert, dass ein anderes Gerät in deinem Netz dir zuvorkommt.

**Nach der Installation, bei jedem Weg gleich:**

1. Öffne im Browser `http://layerholm.local:3000` oder `http://<IP>:3000`. `<IP>` ist die Netzwerkadresse des Rechners, auf dem Layerholm läuft, `3000` der Port (die „Türnummer“ der App).
2. Gib den Einrichtungscode ein und leg dein Konto an. Wo du den Code findest, zeigt dir die Seite.
3. Der Assistent führt dich weiter: Er sucht Bambu-Drucker im Netz und zeigt einen QR-Code fürs Handy.

### Windows

1. **Installieren:** `Layerholm-Setup.exe` doppelklicken. Layerholm läuft danach als Dienst mit dem PC. Node.js (die Grundlage, auf der Layerholm läuft) bringt das Setup mit. Den Einrichtungscode zeigt die letzte Seite des Setups.
2. **Aktualisieren:** vorher eine Sicherung machen. Dann die neue `Layerholm-Setup.exe` ausführen. Deine Daten bleiben.
3. **Zurückgehen:** im Startmenü **Layerholm Vorige Fassung wiederherstellen** öffnen. Lies vorher [Zurück zur vorigen Fassung – Windows](#zurück-zur-vorigen-fassung--windows).
4. **Entfernen:** *Einstellungen › Apps › Installierte Apps › Layerholm › Deinstallieren*. Deine Daten bleiben auf der Platte.

Sonderfälle (nur auf diesem PC, stille Installation, Datenordner, Gast-Pforte): siehe [Windows](#sonderfälle-windows).

### Linux und Proxmox

Proxmox ist ein System, das auf einem Server mehrere abgeschottete Mini-Rechner betreibt. Ein solcher Mini-Rechner heißt **Container**.

1. **Installieren auf Proxmox:** Kopiere `proxmox-install.sh` und `layerholm.tar.gz` nach `/root` auf den Proxmox-Rechner. Öffne die Shell (das Eingabefenster) des Knotens und führe `bash proxmox-install.sh` aus. Das Skript legt den Container selbst an, Enter übernimmt die Vorschläge.
2. **Installieren auf einem vorhandenen Debian:** `tar -xzf layerholm.tar.gz && sudo bash layerholm/install.sh`. Als Benutzer root lässt du `sudo` weg.
3. **Aktualisieren:** vorher eine Sicherung machen. Dann das neue Paket kopieren, entpacken und wieder `bash layerholm/install.sh` ausführen ([Kapitel 6](#6-update-einspielen)).
4. **Zurückgehen:** `bash layerholm/install.sh --rollback` ([was dabei passiert](#wenn-die-neue-fassung-nicht-startet-linuxproxmox)).
5. **Entfernen:** `bash layerholm/install.sh --remove --keep-data` entfernt das Programm, deine Daten bleiben. Ohne `--keep-data` löscht das Skript auch die Daten und fragt vorher.

Sonderfälle: den Container von Hand anlegen ([Kapitel 1](#1-container-in-proxmox-anlegen) und [2](#2-app-in-den-container-kopieren)), von unterwegs zugreifen ([Kapitel 3](#3-auf-dem-handy)), Netzlaufwerk ([Kapitel 4](#4-freigabe-für-druckdateien-druck-erfassen)).

### Docker und NAS

Docker ist ein Programm, das Apps in abgeschotteten Paketen startet. Ein **Abbild** ist die Vorlage für so ein Paket. Ein NAS ist ein kleiner Netzwerkspeicher, etwa von Synology oder QNAP.

1. **Installieren:** Kopiere den Ordner `layerholm` auf das NAS (Synology, QNAP, Unraid, TrueNAS) und starte `docker-compose.yml` als Projekt. Die Datei beschreibt, wie Docker die App startet.
2. **Fertiges Abbild oder selbst bauen:** `docker compose pull` holt das fertige Abbild. Danach startet `docker compose up -d`. Meldet Docker, dass du keinen Zugriff hast, melde dich vorher mit `docker login ghcr.io` an. Selbst bauen geht mit `docker compose up -d --build`. Selbst gebaute Abbilder sind auf Debian 12 geprüft. Das Laden des fertigen Abbilds ist noch nicht geprüft.
3. **Aktualisieren und Zurückgehen:** Merk dir vor jedem Update die bisherige Fassung unter einem zweiten Namen ([Schritte](#zurück-zur-vorigen-fassung--docker)).
4. **Entfernen:** `docker compose down` entfernt den Container. Deine Daten liegen im Ordner `data` und bleiben, bis du ihn selbst löschst.

Sonderfälle: [Sonderfälle Docker und NAS](#sonderfälle-docker-und-nas).

### Home Assistant

Home Assistant ist eine Zentrale für das Smart Home. Erweiterungen, die darin mitlaufen, heißen dort seit Version 2026.2 **Apps (früher Add-ons)**. Diese Anleitung sagt weiter „Add-on“, weil ältere Fassungen so heißen.

1. **Installieren:** zwei Wege, beide in der Datei `DOCS.md` des Add-ons (Ordner `homeassistant/layerholm/`). Über die Adresse `https://github.com/layerholm/layerholm` unter *Einstellungen › Apps › App installieren* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store*; noch nicht geprüft) oder aus dem Paket `layerholm-ha-addon.tar.gz`.
2. **Start:** Add-on starten, **Web-Oberfläche öffnen**. Den Einrichtungscode liest du im Reiter **Protokoll**.
3. **Aktualisieren:** vorher eine Sicherung des Add-ons machen, dann auf der Add-on-Seite **Aktualisieren** (beim Paketweg zuerst die neuen Dateien kopieren, siehe `DOCS.md`).
4. **Zurückgehen:** die Sicherung wiederherstellen ([Schritte](#zurück-zur-vorigen-fassung--home-assistant)).
5. **Entfernen:** Add-on auf seiner Seite deinstallieren. Mach vorher eine Sicherung, damit du deine Daten noch hast.

Sonderfälle: [Sonderfälle Home Assistant](#sonderfälle-home-assistant).

### Raspberry Pi

Ein Raspberry Pi ist ein kleiner Einplatinenrechner.

- **Raspberry Pi:** Nicht an echtem Gerät geprüft. Schreib Raspberry Pi OS **64 Bit** mit dem Raspberry Pi Imager auf die Speicherkarte (Rechnername `layerholm`, SSH an; SSH ist der Fernzugang per Eingabefenster).
- Kopiere das Paket auf den Pi und führe `tar -xzf layerholm.tar.gz && sudo bash layerholm/install.sh` aus. Oder nimm Docker wie auf einem NAS.
- Aktualisieren, Zurückgehen und Entfernen gehen wie unter Linux.

---

## Was Layerholm braucht und was install.sh einrichtet

Das gilt für Linux und Proxmox. Layerholm läuft dort in einem eigenen Debian-Container (LXC, so heißen die Container von Proxmox; Debian ist eine Linux-Variante). Es braucht etwa 150 bis 300 MB RAM (Arbeitsspeicher).

`install.sh` richtet alles Nötige selbst ein:

- Node.js 24 (die Grundlage der App) und Python 3 (eine Programmiersprache),
- Samba (das Netzlaufwerk) und smbclient (für die Kopie auf ein NAS),
- ClamAV (einen Virenscanner für Dateien, die Gäste hochladen),
- avahi (damit der Name `layerholm.local` im Heimnetz funktioniert),
- eine Schrift für PDF-Rechnungen,
- Tesseract (liest den Text auf Belegen, abschalten mit `NO_OCR=1`).

Den Webserver Caddy (ein Programm, das Seiten ausliefert) richtet es nur mit `WITH_PROXY=1` ein. Abschalten kannst du `NO_SAMBA=1` und `NO_CLAMAV=1`.

Die Virensignaturen (die Liste bekannter Schädlinge) lädt ClamAV erst, wenn die Gast-Pforte an ist. Ohne Pforte lädst du sie mit `systemctl enable --now clamav-freshclam`.

**Arbeitsspeicher:** Die App allein braucht 150 bis 300 MB. Mit ClamAV rechne ruhig mit rund 1 GB, beim Nachladen der Signaturen kurz mit bis zu 2 GB. Richtest du die Gast-Pforte mit `WITH_CLAMD=1` ein und hat der Rechner weniger als rund 3,5 GB, lädt ClamAV neue Signaturen nacheinander (`ConcurrentDatabaseReload no`). Dann braucht er weniger Speicher.

Der Container, den `proxmox-install.sh` anlegt, hat 2048 MB. Für die App reicht das, für ClamAV nur knapp. Gib ihm dann mehr Speicher oder lass ClamAV weg (`NO_CLAMAV=1`).

---

## 1. Container in Proxmox anlegen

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

---

## 2. App in den Container kopieren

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

---

## 3. Auf dem Handy

1. Im WLAN zu Hause die Adresse im Browser öffnen.
2. **Zum Startbildschirm hinzufügen** (Android: Menü ⋮, iPhone: Teilen-Symbol). Dann startet es wie eine App.

**Von unterwegs (WireGuard über die FritzBox)**
WireGuard ist ein VPN, also eine verschlüsselte Verbindung in dein Heimnetz.
1. FritzBox: *Internet → Freigaben → VPN (WireGuard) → Verbindung hinzufügen → Vereinfachte Einrichtung → Einzelnes Gerät verbinden*.
2. Auf dem Handy die App **WireGuard** installieren und den QR-Code scannen.
3. VPN einschalten → dieselbe Adresse wie zu Hause öffnen.

> Prüfe vorher unter *Internet → Online-Monitor*, ob dein Anschluss **DS-Lite** ist (du hast dann keine eigene IPv4-Adresse im Internet). Dann klappt WireGuard von außen meist nicht, und Tailscale ist die einfachere Lösung.

**Adresse ohne Portnummer (`layerholm.home`), nur mit Caddy (`WITH_PROXY=1`)**
Mit `WITH_PROXY=1` richtet `install.sh` im Container den Webserver **Caddy** auf Port 80 ein (nur, wenn Port 80 frei ist). Er leitet an die App (Port 3000) weiter. Damit gehen:
- `http://192.168.178.50` (ohne `:3000`): geht sofort.
- `http://layerholm.fritz.box`: geht, wenn das Gerät in der FritzBox `layerholm` heißt: *Heimnetz → Netzwerk →* Gerät `layerholm` bearbeiten → Name `layerholm`.
- `http://layerholm.home`: braucht einen eigenen DNS-Eintrag (eine Zeile im „Telefonbuch“ des Netzes, die einem Namen eine Adresse zuordnet), das kann die FritzBox nicht. Mit Pi-hole oder AdGuard Home: *Lokaler DNS-Eintrag* `layerholm.home → 192.168.178.50`. Nur für einen PC reicht auch eine Zeile in `C:\Windows\System32\drivers\etc\hosts`.

Ohne Caddy gelten dieselben Namen mit `:3000` dahinter (`http://layerholm.local:3000`). Die Adresse mit `:3000` funktioniert immer, ebenso alte QR-Etiketten. Neue Etiketten tragen die Adresse, unter der du die App gerade geöffnet hast.

**Reverse-Proxy auf einem anderen Gerät** (Nginx Proxy Manager, Traefik, Reverse-Proxy des NAS, auch im Docker-Netz)
Läuft Layerholm selbst unter Docker oder als Add-on, erreichst du die App von außen nur per VPN. Der Eintrag unten dient dann nur der richtigen Adresse im Heimnetz.
Dann sieht Layerholm jede Anfrage nur von der Adresse des Proxys. Damit Zugriffe von außen erkannt werden (und z. B. die Zwei-Faktor-Pflicht für draußen greift), Layerholm **über den Proxy** öffnen und dort *Einstellungen › Konto & Benutzer › Zugriff von außen* aufrufen.

Dort steht, von welcher Adresse die Seite gerade aufgerufen wurde. Trage diese Adresse ins Feld „Reverse-Proxy auf einem anderen Gerät (IP-Adressen)“ ein. Es gelten nur Heimnetz-Adressen, höchstens 10. Ändern kannst du die Liste nur aus dem Heimnetz. Ein Proxy auf demselben Rechner (Caddy) gilt immer.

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
3. Im Heimnetz `https://layerholm.meinname.ddnss.de` öffnen und die App neu zum Startbildschirm hinzufügen. In der App unter *Einstellungen › Benachrichtigungen* die „Adresse der App“ und unter *Einstellungen › Lager › QR-Codes und NFC* die Adresse für neue Codes setzen.

Die Zugangsdaten liegen nur im Container (acme.sh). Das Zertifikat erneuert sich alle 60 Tage selbst; eigene Dateien nicht. Erneut starten = Anbieter oder Namen wechseln. Der alte Befehl `https-ddnss.sh` geht weiter (startet das Skript mit ddnss). `http://layerholm.home` und die gedruckten QR-Codes funktionieren weiter.

Weitere Seiten im selben Container (nur mit Caddy): in `/etc/caddy/Caddyfile` einen Block mit Name und Port ergänzen (Beispiel steht in der Datei), dann `systemctl reload caddy`. Bei Updates wird die Datei nicht überschrieben.

**Keine Portfreigabe einrichten.** Die App ist nur fürs Heimnetz bzw. den VPN-Zugang gedacht.
Wer zusätzlich ein Passwort möchte: im Container in `/etc/default/layerholm` die Zeile `APP_PASSWORD=...` aktivieren und `systemctl restart layerholm` ausführen.

---

## 4. Freigabe für Druckdateien (Druck erfassen)

Das Installationsskript richtet im Container eine Netzwerkfreigabe ein. Am Ende der Installation stehen Adresse, Benutzer und Passwort, z. B.:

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

Trage danach in `/etc/default/layerholm` die Zeile `DATA_DIR=/srv/layerholm` ein und starte im entpackten Paketordner `bash layerholm/install.sh`. Das Skript stellt Dienst, Gast-Pforte und Netzwerkfreigabe um. Lies die Warnungen am Ende: Eigene Pfade ändert es nicht, es sagt dir aber, was du anpassen musst. Läuft alles, kannst du `/var/lib/layerholm.alt` löschen.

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

---

## 4a. Bestellmails einlesen

*Einkauf › Eingang* › oben *Aus Bestellmail übernehmen* (die Seite *Bestellmail* ist kein eigener Reiter mehr): Mail als `.eml`, `.msg` oder `.txt` wählen oder den Text einfügen. Vom Handy: Android *Teilen › Layerholm* (App installiert), iPhone die Mail an den Telegram-Bot teilen.

Den Farbcode neuer Rollen holt die App von gleichen Rollen im Lager oder aus der Farbtabelle des Herstellers (Filament Unger, SUNLU PETG).

Neue Rollen gelten als 🔒 eingeschweißt; auf der Rollenkarte *📦 Ausgepackt* bzw. *🔒 Ist eingeschweißt* für Rollen, die schon im Lager sind, oder alle auf einmal über den Hinweis *🔒 … neue Rollen: noch eingeschweißt?* oben im Lager.

**Rollenkarte öffnen:** in der Lagerliste auf die Rolle selbst tippen, nicht auf den Stift, der öffnet nur das Bearbeiten-Formular. Angebrochene Rollen im Vakuumbeutel oder in einer dichten Box: *🔐 Luftdicht verpackt*. Die Zeit fürs Trocknen pausiert bis *📤 Ausgepackt*.

Im Zulauf hakt *📷 Auspacken: Karton scannen* die passende Rolle ab.

- **Bekannte Shops** (Bambu Lab, SUNLU, Amazon, Shopify-Shops wie Biqu, Polymaker, HOZO, Filament Unger, Shelly; PayPal-Belege) erkennt die App sofort, ohne KI.
- **Andere Shops** liest eine KI (optional, im Hintergrund). *Einstellungen → KI*: Anbieter wählen: *Keine KI*, *Eigener KI-Server (Ollama)* (z. B. ein eigener Container, 1 bis 3 Minuten), *Claude (Anthropic-API)* oder *OpenAI-kompatibel* (OpenAI, Mistral, Groq, OpenRouter, LM Studio …, wenige Sekunden).

  Für die API-Anbieter braucht man einen API-Schlüssel vom Anbieter (nach Nutzung bezahlt, ein Abo reicht nicht); er bleibt im Container. Vor dem Senden entfernt die App Adressen, E-Mail-Adressen, Telefonnummern und IBAN aus dem Text. *Verbindung testen* prüft Schlüssel und Modell.

  Dieselbe KI beantwortet freie Fragen an den Telegram-Bot und liest bei der Preisprüfung Preise, die ein Shop nicht maschinenlesbar angibt.
- Das Ergebnis füllt den Wareneingang vor. Gelb = bitte prüfen. Gebucht wird erst mit *Buchen*. Korrekturen (Hersteller, Sorte, Farbe, Kategorie, Shop) merkt sich die App für die nächste Mail.
- Versandmails und Zahlungsbelege werden nicht gebucht, nur der passenden Bestellung zugeordnet. Bereits gebuchte Bestellnummern werden erkannt.
- **Im Zulauf** (*Einkauf › Zulauf*): bestellt, aber noch nicht geliefert.

  In der Mail *🚚 Noch unterwegs: in den Zulauf*, im Wareneingang *🚚 Zulauf*, oder bei einem schon gebuchten Eingang unter *Letzte Eingänge* mit 🚚 einzelne Teile auswählen, auch nur einen Teil der Stückzahl (angebrochene, bedruckte, verbaute Teile oder Rollen in der Mehrfarb-Einheit bleiben gebucht).

  Im Zulauf hakst du ab, was angekommen ist, bei mehreren Stück mit Zähler (z. B. 1 von 3); gebucht wird nur das, der Rest wartet weiter. Garantie läuft dann ab Ankunft. Ist die Ware da: *📦 Ist da: Eingang buchen* holt alles in den Wareneingang, dort Lagerort prüfen und buchen.

  *📅 Erwartet am* merkt Liefertermin und Notiz; überfällige Lieferungen sind markiert.

### Preis-Agent (Einkaufs- und Wunschzettel)

- **Wichtigkeit:** Jeder Eintrag hat eine Wichtigkeit von ★★★★★ *Sofort* bis ★ *Irgendwann* (Auswahl direkt neben dem Namen). Beide Zettel sind danach sortiert, das Wichtigste steht oben.
- **Projekte:** *📁 + Projekt* legt einen Ordner an, z. B. „Wiege-Station“. Ins Feld *Teile mit Links einfügen* kommt eine Zeile pro Teil (Name und Link oder nur der Link), die Preise werden danach automatisch geholt. Die Wichtigkeit des Projekts gilt für alle Teile darin.

  Der Ordner zeigt die Summe, lässt sich auf- und zuklappen und mit einem Tipp komplett auf den Einkaufs- oder Wunschzettel schieben. Beim Bearbeiten eines Teils kannst du es einem Projekt zuordnen. Beim Löschen des Projekts bleiben die Teile lose auf dem Zettel, außer du hakst „Beim Löschen auch alle Teile im Projekt löschen“ an.

- **Shops suchen:** Beim Eintrag auf die Lupe tippen, optional den Herstellerlink einfügen und *🔎 Suchen*. Die App sucht im Internet nach weiteren Shops (mit Link genau nach diesem Produkt über die EAN), holt die Preise und zeigt, wie sicher es dasselbe Produkt ist. Abhaken und *Ausgewählte übernehmen*.
- **Automatisch prüfen:** Alle Shop-Links werden im Hintergrund geprüft, auch wenn die App nicht offen ist. Der Abstand kommt aus *Einstellungen › Einkauf & Bestellwesen*, Feld *höchstens alle … Stunden* (12 = zweimal am Tag). Der günstigste lieferbare Shop wird angezeigt und löst den Hinweis bei Wunschpreis aus.
- **Versand:** Bei jedem Shop steht der Versand dabei, rechts „ges.“ = inkl. Versand. Der günstigste Shop wird nach Gesamtpreis gewählt. Unten im Zettel steht die Summe inkl. Versand, je Shop nur einmal gerechnet, mit „noch … bis versandfrei“.

  Erkannt wird meist nur „versandfrei ab …“; fehlende Beträge unter **🚚 Versandkosten** eintragen (deine Werte werden nicht überschrieben). Bis dahin wird mit dem Schätzwert aus den Einstellungen gerechnet (mit ~ markiert).
- **Shop entfernen:** Eintrag bearbeiten, unten bei *Weitere Shops* auf ✕.
- **KI:** Gibt ein Shop seinen Preis nicht maschinenlesbar an, holt der Server die Seite und lässt die eingestellte KI den Preis aus dem Text direkt unter der Produktüberschrift lesen (nur bei der Hintergrund-/Einzelprüfung, nicht in der Live-Suche).

  Ein KI-Preis wird nur übernommen, wenn er genau so auf der Seite steht, und ist mit „(KI)“ markiert. Abschalten: *Einstellungen › Einkauf & Bestellwesen › Preisprüfung*. Mit Ollama bleibt der Text bei dir, bei Claude oder OpenAI geht er an den Anbieter.
- Amazon prüft keine Preise automatisch, dort bleibt es beim Link. Shops mit Bot-Schutz oder ohne erkennbare Produktüberschrift stehen mit „kein Preis“ da.

### Benachrichtigungen aufs Handy (ntfy, Telegram oder E-Mail)

*Einstellungen › Benachrichtigungen*: Aus, ntfy, Telegram oder E-Mail wählen (E-Mail nur mit der Funktion *E-Mail* und einem eingerichteten Mailserver).

- **ntfy:** App „ntfy“ installieren (Android: Play Store, iPhone: App Store), „Zufällig“ tippen (oder eigenen Namen), speichern, denselben Namen in der ntfy-App abonnieren. Kein Konto nötig.
- **Telegram:** In Telegram @BotFather → `/newbot` → Token hier eintragen und speichern → dem Bot „Hallo“ schreiben → „Chat finden“.
- *Testnachricht senden* prüft die Verbindung. Meldungen (einzeln abschaltbar): Druck fertig/abgebrochen, Rolle in der Mehrfarb-Einheit fast leer (Grenze in g), Wunschpreis/günstiger/wieder lieferbar, Mindestbestand, Trocknen fertig. Jede Meldung kommt nur einmal, bis sich die Lage wieder ändert. Bei kleinen Rollen kommt „fast leer“ erst, wenn höchstens ein Viertel übrig ist (bei 50 g sind das 12 g).
- **Zusätzlich per E-Mail:** Nutzt du ntfy oder Telegram und hast einen Mailserver eingerichtet, setzt du den Haken *Meldungen zusätzlich per E-Mail*. Ruhezeit und Meldungsarten gelten für beide. Geht eine Mail nicht raus, steht der Grund an derselben Stelle.

**Meldung „Druck fertig“** (bzw. „abgebrochen“) enthält: Start, Ende und Dauer (dazu die geplante Zeit aus der Datei), Dateiname und Platte, das verbrauchte Filament je Rolle mit dem Stand danach (g und %), und eine Warnung, wenn eine Rolle dadurch fast leer ist. Bei Abbruch wird der Verbrauch anteilig geschätzt.

Gebucht wird standardmäßig schon beim Druckstart (*Einstellungen › Drucker › Druck beim Start automatisch buchen*, Standard an); ist das aus oder die Rolle nicht eindeutig, erst, wenn du den Druck in der App erfasst.

**Strom (Steckdosen):** Unter *Mehr › Einstellungen › Strom & Steckdosen* Steckdosen eintragen, eine pro Zeile: Shelly (Gen2+) mit IP-Adresse, `tasmota:<IP>`, `fritz` (alle FRITZ!DECT 200/210 der FRITZ!Box) oder statt einer IP-Adresse eine Steckdose aus Home Assistant: `ha:sensor.…` mit Messung (optional `|sensor.…_energie` und `|switch.…` zum Schalten), `ha:switch.…` nur zum Schalten (Schritt für Schritt weiter unten).

⚠ Tasmota, FRITZ!DECT und Home Assistant als Steckdose: Nicht an echtem Gerät geprüft.

Zugänge für FRITZ!Box und Home Assistant stehen darunter unter *Zugänge*. Als Home-Assistant-Add-on bleiben Adresse und Token leer, das Add-on hat den Zugang schon.

Bequemer: **🏠 Aus Home Assistant wählen** listet alle Sensoren mit Leistung in W, ordnet Energie und Schalter über den Namen zu und zeigt darunter *Nur schalten, ohne Messung*; anhaken, *Übernehmen*, *Speichern*. Dann **↻ Dosen abfragen**.
- **Steckdose aus Home Assistant statt IP-Adresse** (jeder Hersteller, den Home Assistant kennt):
  1. Unter *Zugänge* Adresse und Zugangsschlüssel von Home Assistant eintragen. Den Schlüssel erzeugst du in Home Assistant unter *Profil › Sicherheit*. Im Add-on lässt du beide Felder leer.
  2. **🏠 Aus Home Assistant wählen** antippen.
  3. Mit Messung: oben anhaken. Ohne Messung: *Nur schalten, ohne Messung* öffnen, Namen suchen, anhaken.
  4. **Übernehmen**, **Speichern**, dann bei der Dose *Drucker* wählen und wieder speichern.
- **Ohne Messung** (auch Shelly und Tasmota ohne Messung) steht „misst nicht“ statt Watt. Die App schaltet die Dose beim Leerlauf, mit dem Telegram-Knopf, dem Notfall-Knopf, dem Rauchmelder und dem Trockner. Stromverlauf, Strom je Druck und Strom beim Trocknen fehlen dann, und die AMS-Dose erkennt die App nicht.

  Die Druckkosten rechnen mit der Watt-Angabe des Druckers. Von selbst schaltet die App nur aus, wenn der Drucker seinen Zustand und alle Temperaturen meldet. Schalten ohne Messung lief bisher nur mit nachgebauten Steckdosen.
- **Dose gegen ein Modell ohne Messung getauscht?** Dann meldet die App eine fehlende Messung. Entferne den Eintrag, **Speichern**, trag ihn neu ein und speichere wieder.
- **Neue IP einer Shelly-Leiste:** Die App merkt sich die MAC-Adresse jeder Shelly-Leiste (steht in der Liste neben der Leiste).

  Antwortet eine Leiste nicht mehr, sucht die App sie alle 10 Minuten im Heimnetz an ihrer MAC und übernimmt die neue IP samt Zuordnung der Dosen und Stromverlauf (Meldung „Steckdosenleiste hat eine neue IP“). Trägst du die neue IP selbst ein, wird die Zuordnung beim Speichern ebenso übernommen.

  Besser trotzdem eine feste IP in der FritzBox vergeben. Jede Dose zeigt ihre aktuelle Leistung; daneben wählst du, was dran hängt: Drucker oder eine Mehrfarb-Einheit. **Speichern**.
- **Drucker-Dose**: Drucker-Ansicht zeigt die Watt, jede Druck-fertig-Meldung bekommt „⚡ 0,41 kWh · Ø 181 W“, der Wert steht auch beim Auftrag unter *Druck erfassen*. Nur bei Drucken, die die App von Anfang an mitbekommt.
- **Dosen der Mehrfarb-Einheiten**: Beim Trocknen zeigt die Seite *AMS* die Watt, und die Meldung „Trocknen fertig“ nennt Dauer und kWh.
- **Automatisch zuordnen**: Weißt du nicht, welche Mehrfarb-Einheit an welcher Dose hängt, einfach normal trocknen, immer nur eine Einheit gleichzeitig. Nach 1–2 Minuten erkennt die App die Dose, deren Leistung hochgeht, merkt sie sich und schickt „🔌 Steckdose erkannt“. Bereits zugeordnete Dosen werden dabei nie umgestellt.
- **Druckkosten**: Erfasst du einen Druck aus einem Auftrag mit Messwert, nimmt die App für „Strom“ die gemessenen kWh × Strompreis (steht im Formular als „… kWh gemessen“). Ohne Messwert bleibt es bei der Pauschale aus der Watt-Angabe des Druckers.
- **Mehr › Auswertung › Strom**: Zählerstand seit Anschluss je Gerät (kWh und €), Tagesverlauf (7/30/90 Tage) getrennt nach Drucken, Drucker-Leerlauf und Trocknen in der Mehrfarb-Einheit, und eine Tabelle je Monat. Der Verlauf beginnt mit dem Einspielen dieser Version; die App schreibt stündlich mit. Kosten = kWh × Strompreis unter *Einstellungen › Druckkosten*.
- **Bot `/drucker`** zeigt auch die aktuelle Leistung von Drucker und Mehrfarb-Einheit und den Verbrauch heute.
- Dosen mit anderen Geräten (z. B. Handy-Ladegerät) oder freie Dosen auf **„Anderes Gerät“** stellen. Dann zieht die automatische Erkennung sie nie in Betracht. Eine ausgeschaltete Dose steht als „aus“ in der Liste.

**Dem Telegram-Bot schreiben:** `/hilfe` zeigt alle Befehle: `/bestand petg`, `/rolle grün`, `/ams`, `/drucker`, `/angebote` (was ist heute günstig), `/warenkorb`, `/wunsch`, `/knapp`, `/kosten`. Alles andere gilt als Frage an die eingestellte KI (z. B. „Wie viel schwarzes PETG habe ich noch?“), Antwort nach ca. 1 Minute. Der Bot antwortet nur deinem eingetragenen Chat.

### Privat oder Verkauf (Marge)

- Jeder Druck ist **standardmäßig privat**: es zählen nur die Kosten, keine Marge.
- Beim Erfassen (oder später unter *Drucker › Verlauf*, Druck antippen, Feld *Zweck*) „Verkauf“ wählen, dann kommt die Marge drauf: die des Projekts, sonst *Einstellungen › Druckkosten › Marge bei Verkauf*. Der Verkaufspreis steht beim Druck („VK“) und im Projekt-Preisvorschlag (Kosten aller Drucke + Marge nur auf die Verkaufs-Drucke).
- Bisher erfasste Drucke sind nach dem Update alle privat.

### Leerspulen und Wiegen

- *Einstellungen › Lager › Leerspulen*: Gewicht der leeren Spule je Hersteller (z. B. Bambu 237 g, Filament Unger 235 g, Sunlu 221 g).
- Beim Wiegen (⚖) die Rolle **mit Spule** auf die Waage legen und den Wert bei „Mit Spule gewogen“ eintragen. Die App zieht die Leerspule ab.
- Hat eine einzelne Rolle eine andere Spule: Rolle bearbeiten › „Leerspule (g)“. Leer lassen = Wert des Herstellers.
- **Proben bis 50 g:** Beim Anlegen einer Rolle und bei den Leerspulen wählst du auch 50 g. Proben haben keine Spule. Beim Anbrechen oder beim Einlegen in die Mehrfarb-Einheit fragt die App, ob du die Probe auf eine leere Spule gewickelt hast. Sagst du Ja, nimmt sie eine Spule aus den Leerspulen und rechnet deren Gewicht ab.

  Ist die Probe leer, kommt die Spule zurück. Ändern kannst du die Antwort in der Rollenkarte (*🧺 Auf Spule?*).
- **Große Rollen (3 kg, 5 kg):** Rollengewicht eintragen (z. B. 3000). Die Leerspulen-Liste hat je Hersteller eine eigene Zeile pro Rollengröße (Tabelle `spool_tare_size`, 1 kg weiter in `spool_tare`); ohne eigenen Wert gilt der Datenbank-Wert genau dieser Größe. In die Mehrfarb-Einheit legen fragt bei Rollen über 1 kg nach (externe Spule empfohlen).

### QR-Deckel für die Rollen

- *Lager › ▣ QR-Codes*: Anzahl wählen, optional Rollen anhaken, die gleich einen Deckel bekommen. Es kommt eine 3MF für Bambu Studio (bis 16 Deckel pro Platte, Filament 1 weiß, Filament 2 schwarz, QR-Seite liegt auf dem Bett).
- Der Deckel wird bündig ins Nabenloch gesteckt (Standard Ø 55 mm), nichts steht über, er kann also in der Mehrfarb-Einheit bleiben. Für Großspulen im Dialog das Loch wählen: Ø 63 (Sunlu 3 kg), Ø 52, Ø 32 (5 kg, z. B. Polymaker) oder eigenes Maß 30–80 mm; unter 45 mm ohne Nummer (nur Code), NFC-Mulde ab 32 mm.
- Jeder Deckel hat eine eigene Nummer. Scannen öffnet die Rolle (Wiegen, Anbrechen, Verbraucht, Bearbeiten). Ein freier Deckel fragt, auf welche Rolle er kommt. Ist die Rolle leer, Deckel auf die neue Rolle stecken, scannen, neu zuordnen.

### QR-Codes scannen und Fächer zuordnen

- **Scannen:** Knopf oben rechts (⌖) → Handy-Kamera macht ein Foto → die App liest den Code und öffnet die Rolle bzw. das Fach. (Ein Kamera-Livebild geht im Browser nur über HTTPS, darum per Foto.) Die normale Handy-Kamera funktioniert weiterhin auch.
- **Fach-Etikett einem Lagerort zuordnen:** *Einstellungen › Lager › Lagerorte › ✎* beim Ort → Feld „QR-Etiketten“: vorhandene Etiketten antippen oder eintippen (z. B. K-2). Ein Etikett gehört immer zu genau einem Ort.

### USB-Scanner: einstecken, Karton scannen

- **Einstecken:** Der Scanner meldet sich als Tastatur (USB oder Bluetooth). Treiber gibt es keine, ein Klick in ein Feld ist nicht nötig.
- **Scannen:** Die App erkennt einen Scan daran, dass mindestens 6 Zeichen im Abstand von unter 50 Millisekunden ankommen und der Scanner Enter schickt. Normales Tippen zählt nie als Scan. Der Code landet nicht im Textfeld, in dem gerade der Cursor steht.
- **Wareneingang:** Karton scannen → die App sucht die Sorte und legt die Position an. Jeder weitere Scan derselben Sorte erhöht die Anzahl um 1. Ist der Code neu, fragt die App einmal „Welche Sorte ist das?“ und merkt ihn sich.
- **Inventur:** wie ein fotografierter Strichcode (Rolle der Sorte abhaken). **Überall sonst:** das Lager zeigt die Sorte. Ein Scanner mit QR-Leser, der einen Layerholm-Link liefert, öffnet Deckel, Fach oder Rolle.
- **Rückmeldung:** Unten blendet die App kurz den gelesenen Code ein.
- **Abschalten:** *Einstellungen › Funktionen › USB-Scanner*. Das Feld „Nummer eintippen“ der Inventur und das Feld im Zulauf unter „Auspacken“ nehmen den Scan weiter selbst als Text an.
- **Grenzen:** Ein reiner 1D-Scanner liest keine QR-Deckel. Dafür bleibt die Handy-Kamera. ⚠ Bluetooth-Scanner: Nicht an echtem Gerät geprüft.

### Inventur mit dem Handy

- *Mehr › Inventur & Luftfeuchte* → **📷 Fach-Etikett scannen** (oder den Lagerort antippen).
- Dann **📷 Rolle scannen**: entweder den **Strichcode auf dem Karton** (EAN oder Händler-Etikett, z. B. Amazon „X002…“) oder den QR-Deckel. Oder einfach in der Liste abhaken.
- **Rollen ohne Strichcode** (z. B. Filament Unger): die kleine Nummer vom Etikett ins Feld **„Nummer eintippen“** schreiben (z. B. `C33/023`) → OK. Wird wie ein Strichcode gemerkt. Eine neue Nummer mit gleichem Anfang (z. B. `C33/031`) erkennt die App als dieselbe Sorte.
- Kennt die App einen Karton-Strichcode noch nicht, fragt sie **einmal**, welche Sorte das ist (z. B. „Sunlu PETG Schwarz“), und merkt es sich. Danach reicht Scannen, auch beim nächsten Karton gleicher Sorte.
- Jeder Scan hakt eine Rolle dieser Sorte im Fach ab (ungeöffnete zuerst). Liegen mehr da als erwartet, bietet die App an, eine Rolle von woanders **hierher umzubuchen** oder sie als **neue Rolle nachzubuchen**.
- Tipp zum Foto: Strichcode füllt etwa die halbe Bildbreite, gerade, scharf, kein Blitz-Spiegeln. Wird nichts erkannt, einfach noch einmal. Falsche Nummern liest die App nicht, sie meldet dann nur „Kein Code erkannt“.
- Außerhalb der Inventur zeigt ein gescannter Karton im Lager alle Rollen dieser Sorte.
- **Deckel erst beim Anbrechen:** Verpackte Rollen brauchen keinen Deckel, der Karton-Strichcode reicht. Tippst du bei einer Rolle ohne Deckel auf **Anbrechen** (oder wird sie durch Wiegen angebrochen), fragt die App gleich: „Deckel aufstecken?“

  Dann den freien Deckel in die Nabe stecken, **📷 Deckel scannen** oder die Nummer eintippen. „Später“ geht auch. Den Deckel einer bestehenden Rolle siehst du auch im Bearbeiten-Fenster (Rollenkarte › Bearbeiten) in der Zeile **QR-Deckel**: dort kannst du ihn scannen, per Nummer zuordnen oder abnehmen.

  Rollen ohne Deckel zeigen in der Rollenkarte **Deckel zuordnen**. Das Symbol **⋯** rechts in der Lagerzeile öffnet dieselbe Rollenkarte wie ein Tipp auf die Zeile; sie zeigt auch, wann die Rolle zuletzt gewogen wurde (Waage oder von Hand).

### Regal-Clips

- Das Schild hat eine Klemme. Schieb es von vorne über die Strebe, die Rastnasen greifen in die Löcher.
- Du wählst „Klemme (1 Strebe)“ oder „Klemme (2 Streben, Regale nebeneinander)“.
- Bei einer Strebe wählst du rechts oder links und „Innen bündig“ oder „Mittig“. Bündig ragt das Schild 1,5 mm ins Fach und 10,5 mm über die Strebe hinaus (mit NFC 20,5 mm). Mittig steht es je 6 mm über (mit NFC 11 mm). Bei zwei Streben je 2 mm (mit NFC 7 mm).
- Der QR-Code eines Fachs (z. B. 1-01) öffnet das Lager gefiltert auf das Filament-Regal, P-… auf die Panda Station, C-… auf einen Klemm-Clip (jede Kante, Dicke einstellbar), K-… auf ein flaches Schild (Klebeband, Schrauben oder Magnete), S-… auf eine runde Stange, E-… auf einen eigenen Clip (Modell hochladen, braucht eine ebene Fläche ab etwa 17 × 17 mm, mit Fachnummer etwa 25 × 25 mm).

### Drucker-Verbindung (nur lesen)

- *Einstellungen › Drucker*: IP, Seriennummer und den LAN-Zugangscode vom Drucker-Display eintragen, *Speichern & verbinden*. Der Code wird nur im Container gespeichert und nie wieder angezeigt.
- **📡 Im Netz suchen** findet eingeschaltete Bambu-Lab-Drucker im Heimnetz. Die Drucker melden sich selbst, die App hört nur zu und übernimmt IP, Seriennummer und Modell. Den Zugangscode tippst du ab. In Docker im Bridge-Netz (dem abgeschotteten Netz von Docker) kommen die Meldungen nicht an.
- **Andere Hersteller** (Funktion „Druckersuche auch für Klipper, OctoPrint, Prusa & Creality“, ab Werk an): Dieselbe Suche fragt zusätzlich einmal die Adressen deines Heimnetzes an (bis zu 254, höchstens zwei private Netze) und liest bei offenen Ports eine einzige Seite. Sie startet nur auf Knopfdruck. In Docker trägst du dein Heimnetz unter „Anderes Heimnetz durchsuchen“ ein.

  **Hinweis:** Manche Router, Firewalls oder Sicherheitsprogramme melden das als „Portscan“ (jemand prüft, welche Türnummern offen sind). Das ist dann diese Suche, harmlos. Wer sie nicht möchte, schaltet die Funktion unter *Einstellungen › Funktionen* aus, die Bambu-Suche (nur Zuhören) bleibt.
- **Reicht die Rolle?** Warteschlange und Startwarnung vergleichen das Restgewicht der geladenen Rolle mit dem Bedarf und schlagen eine Ersatzrolle aus dem Lager vor. Die Rollenkarte schätzt in der Zeile *Leer* aus dem Verbrauch der letzten Wochen, wann die Rolle aufgebraucht ist.
- Die App liest mit, sie steuert nichts, außer mit den Funktionen Live-Steuerung bzw. Senden an den Drucker (siehe „Warteschlange“ unten). Die Seite *AMS* (bei Creality *CFS*) zeigt dann live, was in jedem Fach steckt (Material, Farbe, Rest in % bei Bambu-Rollen), Feuchte, Temperatur und der laufende Druck. Weicht ein Fach von der App ab, ist es rot markiert.
- **Aufträge automatisch:** Startest du einen Druck, merkt die App das und holt die Druckdatei per FTPS (verschlüsselte Dateiübertragung, Port 990, gleicher Zugangscode) vom Drucker.

  Unter *Drucker › Druck erfassen* steht der Auftrag oben bei „Vom Drucker“ mit Status (läuft, fertig, abgebrochen bei x %), Startzeit und echter Druckzeit; die rote Zahl am Reiter *Druck erfassen* zeigt die Anzahl. *Erfassen* öffnet das Formular vorausgefüllt (Projekt wählen, Rollen prüfen, Ergebnis wählen, speichern).

  Ergebnis: *Gut*, *Mängel* (brauchbar, aber nicht perfekt, z. B. Überhänge; zählt als gelungen), *Teilweise* (einzelne Teile verloren, z. B. 6 gut von 8) oder *Fehldruck*. Abgebrochene Drucke kommen als Fehldruck mit anteiligem Filament. Nicht erfassen = 🗑 (verwerfen). Abschalten: Haken „Druckdatei beim Start vom Drucker holen“.

  Die Netzlaufwerk-Freigabe funktioniert weiterhin.
- **Raise3D Pro2 / Pro2 Plus** (Funktion `raise3d`, *Für Fortgeschrittene*, Standard aus): Die App liest über die lokale „Remote Access API“ (Port 10800) Stand, Fortschritt, Restzeit, beide Düsen, Bett und Dateinamen.

  Am Drucker unter *Machine › Developer* „Enable Remote Access API“ einschalten; das Zugriffspasswort („Access password“) trägst du bei der Anbindung als Code ein. Nur lesen: keine Steuerung, kein Senden, keine Druckdatei. Nicht an echtem Gerät geprüft.
- **Kamerabilder** laufen je Drucker durch eine Schleuse (`camera_gate`, Standard an): höchstens eine Abfrage gleichzeitig, ein Mindestabstand und nach Fehlern eine Pause. Das schützt Drucker wie die H2C, die nur wenige Verbindungen vertragen. Ausschalten holt jedes Bild direkt.
- Steht dort „Drucker lehnt ab“, obwohl der Code stimmt, sperrt die Firmware fremde Programme. Dann muss am Drucker der LAN-Modus mit Entwicklermodus an. Das schaltet allerdings Cloud und Handy-App ab, also gut überlegen.

### Ablauf eines Drucks (empfohlen)

1. **Druck am Drucker starten**, sonst nichts tun.
2. Die App holt die Datei und **bucht den Druck sofort** (Filament wird abgezogen). Unter *Drucker › Verlauf* steht er oben als **🖨 läuft**.
3. **Abbruch:** Filament wird auf den erreichten Anteil korrigiert, Ergebnis „Fehldruck“.
4. **Ende:** echte Druckzeit, gemessener Strom und ein **Kamerabild vom Ergebnis** kommen an den Druck. Er steht dann als **⭐ bewerten** oben unter *Drucker › Verlauf* (mit Zahl am Reiter), Telegram meldet „Druck fertig – bitte bewerten“.
5. **Bewerten:** in Telegram *✓ Gut · ~ Mängel · ✗ Fehldruck* tippen oder in der App den Druck öffnen, Rollen prüfen (falsche hier ändern, wird umgebucht), Ergebnis und Grund wählen, Speichern. Eigene Gründe: „+ Neuer Grund“.

Ist bei einem Filament die Rolle nicht eindeutig, bucht die App nicht automatisch. Dann erfasst du wie früher unter *Druck erfassen*. Abschalten: *Einstellungen › Drucker › Druck beim Start automatisch buchen*.

**Grenzen beim Erfassen:** Mengen werden wie Beträge gelesen („1.000“ = 1000 g, „1,5“ = 1,5 g). Höchstens 20 kg je Rolle (über alle Positionen zusammen), 10 000 Kleinteile, Druckname bis 200 Zeichen; Unlesbares oder Negatives lehnt die App mit einer Meldung ab.

Wird derselbe Druck kurz hintereinander zweimal abgeschickt (Doppelklick, schlechtes Netz), bucht die App nur einmal und meldet beim zweiten Mal „schon gebucht“ (409). Offline Vorgemerktes geht trotzdem durch. Im Wareneingang: Menge ganze Stück ab 1, Gewicht über 0, Preis nicht negativ, Belegdatum höchstens morgen.

Mahnstufen: höchstens drei, ganze Tage, nicht fallend.

### Helfer rund um den Druck (Telegram)

- **Buchen per Knopf** (nur wenn nicht schon beim Start gebucht): Unter „✅ Druck fertig“ stehen *✓ Gut · ~ Mängel · ✗ Fehldruck*. Ein Tipp bucht den Druck mit den vorgeschlagenen Rollen (wie beim Erfassen), Projekt/Grund/Notiz später unter *Drucker › Verlauf*. Knöpfe gibt es nur, wenn für jedes Filament eine Rolle eindeutig erkannt wurde. Sonst erfasst du wie bisher in der App.
- **Startwarnung:** Sobald die Druckdatei geholt ist, prüft die App, ob die Rollen reichen („braucht 180 g, Rest ca. 120 g“).
- **Pause:** Pausiert der Drucker (Spaghetti-Erkennung, Filamentende, Fehler …), kommt sofort „⏸ Druck pausiert“ mit Grund im Klartext und Kamerabild.
- **Bett abgekühlt:** Nach dem Druck kommt „🧊 Teil kann runter“, sobald das Bett unter die eingestellte Temperatur (Standard 35 °C) fällt.
- **Druckerfehler (HMS, das Fehlermeldesystem von Bambu)** stehen im Klartext auf der Seite *AMS*, bei /drucker und als Meldung. Die Texte holt die App von Bambu (deutsch, sonst englisch), sobald du einen Bambu-Drucker eingetragen hast, und dann einmal pro Woche. Codes, die Bambu nicht kennt, werden nur angezeigt, nicht gemeldet.
- **Kamerabild** bei Druckende, Pause und mit **/bild**. Am Drucker muss *LAN-Liveview* an sein; testen unter *Einstellungen › Drucker › 📷 Kamera testen*. Die H2C (wie H2D/X1) schickt das Bild als Videostream über Port 322; das Einzelbild holt **ffmpeg**, das einmalig im Container installiert werden muss: `apt install -y ffmpeg`.

  Ältere Modelle (P1/A1) laufen ohne ffmpeg über Port 6000. Liegt ffmpeg an einem ungewöhnlichen Ort, trägst du den vollständigen Pfad in der Umgebungsvariable `LAYERHOLM_FFMPEG` ein (zum Beispiel `LAYERHOLM_FFMPEG=/opt/ffmpeg/bin/ffmpeg`).
- **Ruhezeit** (*Einstellungen › Benachrichtigungen*, z. B. 22–7 Uhr): nachts kommt nur Dringendes sofort, zum Beispiel Fehler, Pausen, Abbrüche und Warnungen zum Start oder zur Sicherheit. Alles andere sammelt die App und schickt es morgens (mit Uhrzeit, ohne Foto).
- **Suche:** Dem Bot einfach „petg schwarz“ oder „Wo ist PETG schwarz?“ schreiben. Die Antwort kommt sofort mit Ort bzw. Fach und Rest.

### Strom: Leerlauf und alte Daten

- **Leerlauf** (*Einstellungen › Strom & Steckdosen › Leerlauf*): Hinweis nach 30 min ohne Druck, mit Knopf „🔌 Drucker ausschalten“ (danach „Wieder einschalten“). Wahlweise automatisch aus nach 60 min. Nie, solange er druckt, eine Mehrfarb-Einheit trocknet (braucht den Drucker-Strom) oder eine Heizung (Düse, Bett oder Bauraum) über 50 °C ist. ⚠ Automatisches Ausschalten nach Leerlauf: Nicht an echtem Gerät geprüft.

  Misst die Dose nicht, schaltet die App nur aus, wenn der Drucker seinen Zustand und alle Temperaturen meldet. PrusaLink-Drucker und Drucker ohne Druckbett schaltet sie nie von selbst aus.
- **Alte Daten aus der Shelly Cloud:** Server und Schlüssel aus der Shelly-App (*Benutzereinstellungen › Cloud-Autorisierungsschlüssel*) eintragen, *Testen*, dann *Importieren*. Übernommen wird nur die Zeit vor der eigenen Aufzeichnung. Die Cloud-Schnittstelle dafür ist kaum dokumentiert. Zeigt *Testen* keine Werte, bitte die Meldung notieren.

### Filament, Deckel, Planung

- **Hitzefeste Deckel:** Rollen, die heiß getrocknet werden (ASA, ABS, PA, PC …, Liste unter *Einstellungen › Druckkosten › Trocknen*), bekommen Deckel mit **Nummern ab 901**. Im Dialog *QR-Codes* den Haken „🔥 Hitzefest“ setzen und die Deckel in ASA/PC drucken. Beim Zuordnen warnt die App, wenn ein normaler PETG-Deckel auf so eine Rolle soll.
- **Etikett (Papier, 62 × 29 mm):** Rollenkarte › *🏷 Etikett*. QR führt zur Rolle (bzw. zu ihrem Deckel).
- **Rest per Waage:** *Wiegen* › „Mit Spule gewogen“. Ist das Leergewicht des Herstellers unbekannt, einmal eine leere Spule wiegen und daneben eintragen. Der Wert gilt dann für alle Rollen des Herstellers.
- **AMS-Rest abgleichen:** Weicht der Rest, den das AMS bei Bambu-Rollen meldet, deutlich von der App ab, steht auf der Seite *AMS* „AMS-Wert übernehmen“.
- **Trocknen-Hinweis:** Die App prüft täglich um 10 Uhr, ob Rollen zu lange offen sind (TPU/PVA/PA 1 Woche, PC 2, PETG 4, ASA/ABS 6, sonst Einstellung) oder eine Mehrfarb-Einheit mit feuchteempfindlichem Filament ab 40 % Luftfeuchte hat. Dann meldet sie sich per Telegram: zu offenen Rollen höchstens einmal pro Woche, zur feuchten Einheit höchstens einmal am Tag.
- **Druckzeit-Erfahrung:** Aus Drucken mit echter Zeit vom Drucker lernt die App, wie genau die Slicer-Zeit ist, und schlägt beim Erfassen ohne Auftrag die realistische Zeit vor.
- **Reiter unten:** ab Werk fünf: Lager · AMS/CFS · Drucker · Einkauf · Mehr. Mit der Funktion *Modell-Bibliothek* kommt *Modelle* dazu. *Kosten* liegt unter *Mehr › Auswertung*. Die Leiste ist frei wählbar: *Einstellungen › Darstellung › Leiste unten* (Funktion *Eigene Leiste unten*), bis zu fünf Bereiche je Konto, *Mehr* bleibt immer der letzte Reiter.
- **Reiter AMS** (bei Creality *CFS*): *Live* (was der Drucker meldet, mit Grafik) und *Liste* (Belegung laut App, geht auch ohne Drucker). In beiden: Rolle antippen → wechseln, Rest anpassen, herausnehmen, bearbeiten; leeres Fach antippen → Rolle einlegen. Beim Herausnehmen ist „Danach gleich eine neue Rolle in dieses Fach legen“ angehakt. Dann kommt direkt die Auswahl für die neue Rolle.
- **Reihenfolge der Einheiten:** Am PC (ab etwa 900 Pixel Breite) stehen die Einheiten der linken Düse links und die der rechten Düse rechts, der Druckkopf in der Mitte. Auf dem Handy stehen sie untereinander, die der rechten Düse oben. Das gilt mit und ohne Filamentweiche.
- **Vom Lager in die Mehrfarb-Einheit:** Rollenkarte › *🧩 Ins AMS legen* (bei anderen Herstellern entsprechend), dann Drucker, Einheit und Fach antippen (belegtes Fach: alte Rolle zurück ins Lager oder verbraucht). Nach *Anbrechen* bietet die App das gleich an (nach dem Deckel, falls einer aufgesteckt wird).
- **Ersatzrolle (Filament-Backup):** Läuft eine Rolle mitten im Druck leer und der Drucker wechselt selbst auf eine Rolle gleicher Sorte in einem anderen Fach, merkt die App das. Gebucht wird: erste Rolle ihr Rest (sie steht danach auf 0), Ersatzrolle der Rest des Drucks. Voraussetzung: die Ersatzrolle ist in der App dem Fach zugeordnet (einlegen oder Bambu-Chip). Im Druck-Verlauf steht „🔁 Ersatzrolle übernommen“.
- **Reiter Drucker** hat oben eine eigene Leiste: *Drucker* (live mit Grafik, Temperaturen, Platte und dem Verlauf des laufenden Drucks) · *Druck erfassen* (oben „Vom Drucker“: Aufträge zum Erfassen mit Grund, „Schon gebucht“; darunter „Selbst erfassen“: Hochladen, Datei aus dem Druckordner, von Hand) · *Verlauf* (alle Drucke, Bewerten) · *Warteschlange* (geplante Drucke mit benötigtem Material).

  Rote Zahlen zeigen, wo etwas zu tun ist; die Zahl am Reiter unten ist beides zusammen.
- **Verlauf je Druck:** Die App schreibt bei jedem Auftrag mit Uhrzeit mit, was passiert: gestartet, pausiert (mit Prozent/Schicht), Grund der Pause und Druckerfehler im Klartext, fortgesetzt, fertig/abgebrochen, „Teil kann runter“. Das steht auch dann drin, wenn Telegram/ntfy aus ist.

  Zu sehen beim laufenden Druck unter *Drucker*, bei neuen Aufträgen („🕒 Verlauf“) und im gebuchten Druck (*Verlauf* › Druck antippen). Gab es Meldungen, ist er markiert und aufgeklappt.
- **Wo hakt es?** *Mehr › Auswertung › Übersicht*, Abschnitt „Drucke“: Probleme (Fehldruck, teilweise, Mängel) nach Druckplatte, Hotend und Material × Grund.
- **Geplante Drucke:** Im Projekt *+ Datei* (aus dem Druckordner) mit Anzahl. Die App zeigt, ob das Filament für alle offenen Planungen reicht, und setzt Fehlendes auf Wunsch auf den Einkaufszettel.
- **Bambu-Rollen am Chip:** Der Drucker meldet bei Bambu-Rollen die Chip-Nummer. Steckt die Rolle laut App schon im richtigen Fach, verknüpft die App den Chip selbst; sonst steht auf der Seite *AMS* „🔖 Bambu-Chip noch keiner Rolle zugeordnet – Zuordnen“. Danach legt die App die Rolle automatisch in das Fach, in dem der Drucker sie meldet, auch nach dem Umstecken. Rollenkarte zeigt „🔖 Bambu-Chip verknüpft“.
- **NFC-Aufkleber:** Rollenkarte › *📶 NFC* zeigt den Link zum Beschreiben (App „NFC Tools“ › Schreiben › URL). Hat die Rolle einen Deckel, gehört der Link zum Deckel und bleibt gültig, wenn der Deckel weiterwandert. Nicht schreibschützen. Funktioniert wie der QR-Code nur im Heimnetz.
- **Vorschaubild:** Beim Buchen speichert die App das Plattenbild aus der Druckdatei. Es steht unter *Drucker › Verlauf* in der Liste und im Druck neben dem Kamerafoto; ohne Kamera geht es auch mit der Telegram-Meldung mit.
- **Filament-Datenbank:** Beim Anlegen/Bearbeiten einer Rolle oben „🔎 Aus Filament-Datenbank übernehmen“, z. B. „polymaker asa schwarz“ (deutsche Farbwörter gehen). Füllt Hersteller, Material, Farbe, Farbcode, Gewicht und Leerspule. Quelle: SpoolmanDB (Gemeinschaftsprojekt).

  Die App lädt sie erst, wenn du sie brauchst, und hält sie danach wöchentlich aktuell. Sobald Hersteller und Material eingetragen sind, sucht die App **von selbst** und klappt passende Vorschläge auf. Übernommen wird erst, wenn du einen antippst.
- **Eigene Filamentprofile aus dem Slicer:** Bambu Studio/OrcaSlicer *Datei › Exportieren › Preset-Paket exportieren* (Filament), PrusaSlicer/SuperSlicer
  *Datei › Export › Config-Bundle exportieren* (oder die .ini aus dem Benutzerordner), Cura *Einstellungen › Konfigurieren › Materialien › Material wählen › Exportieren* (.xml.fdm_material).
  Datei unter *Einstellungen › Lager › Filamentprofile aus dem Slicer* hochladen; den Slicer erkennt die App am Inhalt. Die Profile erscheinen in derselben Suche ganz oben („Eigenes Profil“) mit Temperaturen, Flussrate und Preis.
- **Filamentprofile (Mehr › Sorten & Farben › Filamentprofile):** zeigt je Profil nur, was gegenüber dem Vergleichsprofil anders ist.

  Vorgegeben ist das Generic-Profil aus Bambu Studio („Generic PLA/PETG/… @BBL H2C“ für dieselbe Düse), im Dialog unter „Vergleichen mit“ auch eines deiner eigenen Profile (gleiches Material zuerst; die Wahl merkt sich das Gerät je Sorte). Generic-Werte von OrcaSlicer, PrusaSlicer oder Cura sind nicht hinterlegt.

  Die Änderungen stehen gegliedert wie in Bambu Studio (Filament, Kühlung, Überschreibung, Erweitert, Multi-Filament). *Vergleich* stellt alle Profile eines Materials nebeneinander, mit der Spanne deiner Werte als Startpunkt für ein neues Profil. Mehrfachwerte stehen je Extruder-Variante (Standard / High Flow).

- **Kosten je Drucker:** Bei Kosten, Hotends und Druckplatten (ab zwei Druckern) „Gehört zu Drucker“ wählen. *Mehr › Auswertung › Übersicht* zeigt im Abschnitt *Kosten je Drucker* Anschaffung, Zubehör/Ersatzteile/Hotends, Filament, Strom und laufende Kosten pro Druckstunde; *Mehr › Auswertung › Kosten* filtert oben nach Drucker.
- **Umlegen zwischen Einheiten (z. B. nach dem Vortrocknen im AMS HT):** Fach im normalen AMS antippen › „🔁 Rolle aus … hierher umlegen“. Der Knopf erscheint, sobald dieselbe Sorte in einem anderen Fach steckt. Alte Rolle zurück ins Lager oder „Ist verbraucht“. Beim Wechseln steht dieselbe Sorte oben in der Auswahl.
- **Verbrauch je Rolle:** Aus dem Steckbrief zeigt *Verbrauch* alle Rollen der Farbe; oben lässt sich jede Rolle einzeln wählen (benannt nach Platz bzw. Deckel, mit Rest und Kaufdatum).
- **Hilfe in der App:** Knopf **?** oben rechts (Hilfe zur aktuellen Seite), *Mehr › Hilfe & FAQ* mit Suche und häufigen Fragen; die vier Hefte als PDF (Schnellstart, Handbuch, Installation und Einrichtung, Vorstellung: `public/schnellstart.pdf`, `public/handbuch.pdf`, `public/einrichtung.pdf`, `public/vorstellung.pdf`, gebaut mit `tools/build-booklets.mjs --pdf`) unter *Mehr › Handbuch & PDFs*.

- **Ladenhüter:** Angebrochene Rollen, die länger als 90 Tage (einstellbar unter *Einstellungen › Druckkosten › Trocknen*) nicht benutzt wurden, stehen als Hinweis im *Lager* und kommen montags um 10 Uhr per Telegram.

### Darstellung und Funktionen

- *Einstellungen* ist in aufklappbare Gruppen sortiert: Konto & Benutzer, Darstellung, Drucken für andere, Funktionen, Lager, Einkauf & Bestellwesen, Drucker, Strom & Steckdosen, PV-Anlage, Waage, Druckkosten, Rechnungen & Angebote, Benachrichtigungen & E-Mail, Home Assistant, Spoolman-Schnittstelle, KI, Datensicherung & Export, Zeitzone, Speicherplatz, Modell-Bibliothek; dazu *Waage selbst bauen* (Gruppen abgeschalteter Funktionen fehlen).
- **Darstellung:** Hell oder dunkel (*Automatisch, Hell, Dunkel, Nach Uhrzeit*) und elf Stile, z. B. *Layerholm, Klassisch, Glas, Windows 11* und *Werkstatt*. Das gilt nur für das jeweilige Gerät. Ausnahmen: die **Leiste unten** gilt je Konto auf allen Geräten, das **Hintergrundbild** für alle Geräte (je Gerät abschaltbar).
- **Drucker & Mehrfarb-Einheiten live:** *Mit Grafiken* (gezeichneter H2C mit klarer Tür, AMS 2 Pro / AMS HT mit den echten Rollen und Füllständen, laufende Rolle dreht sich) oder *Bisherige Ansicht*.
- **Emoji beim Drucken:** In der Drucker-Ansicht entsteht beim Drucken das gewählte Emoji Schicht für Schicht auf dem Bett, in der Farbe des Filaments; bei Farbwechseln mehrfarbig (die App merkt sich jeden Wechsel). Bei 100 % ist es ganz zu sehen. Alternativ in den Original-Farben.
- **Funktionen:** Alles, was du nicht brauchst, abschalten. Es verschwindet aus den Reitern, aus *Mehr* und aus den Einstellungen. Daten bleiben erhalten. PV, NFC und Waage sind anfangs aus.

### PV-Anlage (Home Assistant)

- *Einstellungen › Funktionen › PV-Anlage* einschalten, dann *Einstellungen › PV-Anlage*: Haken „Ich habe eine PV-Anlage“, Einspeisevergütung (€/kWh), Adresse von Home Assistant (z. B. `http://192.168.178.50:8123`), langlebiger Zugangsschlüssel (HA › Profil › Sicherheit › *Token erstellen*) und der Sensor für den Netzbezug in Watt (z. B. `sensor.netzbezug`).

  *Testen* zeigt den aktuellen Wert. Als Home-Assistant-Add-on Adresse und Schlüssel leer lassen. Dann gilt der Zugang des Add-ons.
- Der Sensor muss **positiv sein, solange Strom aus dem Netz kommt** (negativ = Einspeisung). Ist es bei dir umgekehrt: Haken „Vorzeichen umdrehen“.
- Die App fragt alle 15 s ab. Kommt gerade nichts aus dem Netz, kostet der Strom für Drucker und Mehrfarb-Einheit nur die Einspeisevergütung (die dir entgeht). Bezieht das Haus z. B. 100 W, während Drucker + Mehrfarb-Einheit 300 W ziehen, wird 1/3 zum Netzpreis gerechnet. Gilt für Druckkosten und die Seite *Strom* (dort steht der PV-Anteil).
- Ohne Messwert (HA nicht erreichbar) rechnet die App sicherheitshalber alles zum Netzpreis. Frühere Drucke bleiben, wie sie waren.

### Modell-Bibliothek, Leerspulen, Trocknen, Jahresrückblick, Import

- **Funktionen an/aus:** alles unter *Einstellungen › Funktionen*. Anfangs aus: `library`, `homeassistant`, `spoolman` (auch der Server sendet/antwortet nur, wenn die Funktion an ist). An: `maintenance`, `archive`, `queue`, `queue_schedule`, `drying_log`, `empty_spools`, `year_review`, `import`.
- **Modell-Bibliothek:** speichert STL-, 3MF- und OBJ-Dateien mit Vorschaubild und 3D-Ansicht, höchstens 1 GB je Datei. Plane genug Platz ein, je nach Sammlung 20 bis 50 GB.
- **Leerspulen:** zählt deine leeren Spulen je Sorte. Wird eine Rolle leer, kommt eine Spule dazu (wenn „automatisch zählen“ für die Sorte an ist). Die App warnt, wenn Nachfüllpackungen die freien Spulen übersteigen.
- **Leere Spule nach „Verbraucht“:** Der Dialog „Rolle verbraucht“ (Liste oder Rollenkarte) fragt „🧺 Leere Spule zu den Leerspulen buchen?“ Die passende Sorte (gleicher Hersteller und Größe) vorausgewählt, sonst „neu: <Hersteller> · Leerspule <Größe>“; *Ja, buchen* / *Nein, weggeworfen*.

  Dieselbe Rolle lässt sich nicht doppelt buchen, bei Refills kommt die Frage nicht. Sammelaktionen (mehrere Rollen verbraucht) zählen wie bisher automatisch, allerdings nur Sorten mit „Beim Aufbrauchen automatisch +1“.
- **Leerspulen verkauft / entsorgt:** *Lager › Leerspulen* › „💶 Verkauft“ bzw. „🗑 Entsorgt“: Anzahl je Sorte, bei Verkauft dazu Erlös gesamt (€) und optional eine Notiz (z. B. Kleinanzeigen). Der Erlös wird nach Stückzahl auf die Sorten verteilt und im Verlauf gezeigt; oben steht „Bisher X verkauft für Y € · Z entsorgt“. Mehr als vorhanden geht nicht.
- **Trocknungsprotokoll:** Trocknen in der Mehrfarb-Einheit (ab 20 Minuten) mit Dauer und Strom, „heute getrocknet“ und eigene Einträge.
- **Warteschlange, geslicte Dateien:** Datei hochladen (*Warteschlange › 📤*), aus Druckordner oder Archiv einplanen oder im Druckordner in den Ordner `Warteschlange` legen. Die App holt sie nach bis zu 30 Sekunden ab. Nicht lesbare Dateien heißen danach `….fehler`, und du bekommst eine Meldung. *▶ Im Slicer öffnen* erzeugt einen Link, der 30 Minuten gilt und nur diese eine Datei öffnet (mit Bambu Studio 02.09 getestet).
- **An Drucker senden:** bei Klipper, OctoPrint und PrusaLink. Der Drucker muss verbunden und frei sein, beim Starten bestätigst du, dass das Bett frei ist. Bei Bambu nur mit der Funktion „Datei an Bambu senden und starten“ (siehe unten), sonst „Im Slicer öffnen“.
- **Warteschlange, Zeitplan:** je geplantem Druck geschätzte Start/Ende je Drucker (Slicer-Zeit, 5 min Abräumen), passender Drucker bevorzugt, sonst „Filament wechseln“.
- **Jahresrückblick:** Drucke, Kilogramm, Zeit, Kosten, Käufe, Farben, Materialien, Modelle, Drucker und Rekorde eines Jahres.
- **Import:** .xlsx, CSV (Trenner Semikolon, Komma oder Tab), Spoolman-Server; Spaltenzuordnung in der Vorschau, auch Export aus Spoolman (CSV oder JSON) und aus Bambuddy (CSV), höchstens 20 MB und 5000 Zeilen; „Anzahl“ = mehrere Rollen, letzter Import zurücknehmbar (nur unbenutzte Rollen).

### Lager-Helfer

Alles einzeln unter *Einstellungen › Funktionen* (in aufklappbaren Bereichen, oben ein Suchfeld „Funktion suchen …“).

- **Werte aus der Filament-Datenbank:** Beim Anlegen aus der Datenbank Haken „Auch für den Steckbrief übernehmen“ setzen. Er übernimmt Temperaturen und Dichte, nur in leere Felder.
- **Restlänge in Metern** (`length_meters`): ungefähr aus Dichte (Steckbrief, sonst Standard je Material) und 1,75 mm.
- **Leerspulen-Gewicht lernen** (`learn_empty_weight`): beim „Verbraucht“ die leere Spule wiegen, gemerkt je Hersteller und Rollengröße.
- **Sammelaktionen** (`bulk_actions`): „☑ Auswählen“ im Lager: umlagern, getrocknet, luftdicht, Einkaufszettel, verbraucht. Danach ein paar Sekunden **Rückgängig** (`undo`, auch nach Verbraucht/Angebrochen/Getrocknet).
- **Lager-Werkzeuge** (*Mehr › Lager-Werkzeuge*, `#stock-tools`): Resteverwertung, Rolle per Farbe suchen, Sorten vergleichen, Aufräum-Hinweise, Preisentwicklung, verliehene Rollen (Rückgabedatum, Erinnerung täglich um 10 Uhr, wenn überfällig), Material-Ratgeber. Charge/Lot und Verleihen stehen auf der Rollenkarte.
- **Mehrere Standorte** (Keller, Werkstatt …): Lagerorte mit Unterorten („liegt in“, *Einstellungen › Lager*), Umziehen per Sammelaktion „umlagern“.
- **Lagerort nur für Zubehör und Ersatzteile** (z. B. die Schublade der Panda-Station): Beim Anlegen unter *Art* „Zubehör und Ersatzteile“ wählen. Dort liegt nie Filament. Der Ort fehlt in jeder Rollen-Auswahl, auch an der Waage, im Wareneingang und beim Umlagern.

  Bei Düsen und Kleinteilen wählst du ihn als Lagerort; die Liste der Lagerorte zeigt, wie viele Teile dort liegen. Er belegt im Oberort keinen Platz. Ein Ort mit Rollen lässt sich nicht umstellen. Bestehende Lagerorte bleiben Filament-Lager.
- **Etikett-Foto** (`label_photo`, Standard aus): Neue Rolle › „📷 Etikett fotografieren, KI füllt aus“. Braucht *Einstellungen › KI*: Ollama mit Bildmodell (Feld „Bildmodell“, z. B. `qwen2.5vl:3b` oder `gemma3:4b`) oder Claude/OpenAI per API-Schlüssel. Dann geht das Foto an den Anbieter.

### Drucken, Wartung, Sicherheit

- **Druckstatistik** (*Mehr › Auswertung › Druckstatistik*, `#print-statistics`): Übersicht mit wählbarem Zeitraum (Standard: letzte 6 Monate; auch aktueller/letzter Monat, Jahr), Galerie der fertigen Drucke, Verlauf und Druckprofil je Modell, Drucker im Vergleich (inkl. Druckzeit gegenüber Slicer), Fehldrucke je Sorte, Verbrauch je Person. Im Druck-Verlauf das Foto vom Druckende (`history_photo`).
- **Etikett fürs fertige Teil** (`part_label`): im Druck „🏷 Etikett fürs Teil“: QR-Aufkleber 62 × 29 mm, der Scan öffnet den Druck.
- **Wartung:** Link zur Anleitung je Aufgabe, sonst Suche im Hersteller-Wiki (`maintenance_links`); Ersatzteile aus den Kleinteilen, beim Erledigen abgebucht, fehlt es → Einkaufszettel (`spare_parts`); bei Bambu-Fehlern (HMS) Link ins Bambu-Wiki (`error_help`).
- **Warteschlange:** Stückliste je Projekt („7 von 14 Teilen fertig“), Liefertermin mit Erinnerung, Rollentausch-Vorschlag, Ruhezeiten je Drucker (*Einstellungen › Drucker*), Drucken mit Sonnenstrom (PV-Fenster im Zeitplan).
- **Zeitraffer** (`timelapse`, Standard aus): Video beim Druck und per Telegram; braucht `apt install -y ffmpeg` und Speicher. Intervall und Aufbewahrung unter *Einstellungen › Drucker*.
- **Datei an Bambu senden und starten** (`bambu_send`, Standard aus, nur mit Live-Steuerung, **auf eigene Gefahr**, denn Bambu dokumentiert das nicht offiziell): Warteschlange › „📤 An … senden“ lädt die `.gcode.3mf` per FTPS (Port 990) auf die SD-Karte und startet sie.

  Fächer nach Material und Farbe; fehlt ein Filament, kein Start. Zwei Düsen: nur hochladen. Wählbar: Bett vermessen, Zeitraffer am Drucker. Bestätigung „Bett frei“ und „auf eigene Gefahr“. Das Senden ist an keinem echten Drucker erprobt.
- **Sicherheit** (alles Standard aus): Filamenttrockner über Steckdose (Dose unter *Strom* als „Filamenttrockner“), Notfall-Knopf „Alle Drucker aus“ (auf eigene Gefahr), Rauch-/Temperaturmelder über Home Assistant (schaltet Drucker-Steckdosen aus, ersetzt keinen Rauchmelder). Rauch-/Temperaturmelder: ⚠ Nicht an echtem Gerät geprüft. ⚠ Eigene Filamenttrockner an einer Steckdose: Nicht an echtem Gerät geprüft. ⚠ Notfall-Knopf „Alle Drucker aus“: Nicht an echtem Gerät geprüft.

### Verkauf (Kunden und Rechnungen ab Werk aus, Tafel an)

- **Auftrags-Tafel** (*Mehr › Tafel & Kalender*): Anfrage → Angebot → In Druck → Fertig → Abgeholt/verschickt.
- **Kunden** mit Anschrift, Umsatz je Kunde.
- **Nutzungsart „Ich verkaufe“, Haftung:** Layerholm wird privat und ohne Geschäftstätigkeit bereitgestellt (kostenlos, ohne Spenden, Werbung, bezahlten Support und Datenerhebung).

  Wer es gewerblich nutzt, etwa für Verkäufe, tut das auf eigenes Risiko; für Rechnungen, Steuern, Datenschutz und die verkauften Teile ist allein der Betreiber verantwortlich. Das ist keine Rechtsberatung und keine Zusage, dass die Haftung damit ausgeschlossen ist.

  Wählst du „Ich verkaufe“ zum ersten Mal, zeigt die App einmalig einen Hinweis dazu. Ausführlich: [docs/legal/DISCLAIMER.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md).
- **Tafel nur für ausgewählte Projekte** (`board_selection`, Standard an): Projekte aus Druckwünschen stehen von selbst auf der Tafel, selbst angelegte nicht (bei „Ich verkaufe“ schon). Im Projekt entscheidet der Haken **Auf der Tafel zeigen**. Aus: alle Projekte stehen auf der Tafel.
- **Termine bei Druckwünschen:** Gäste können sich einen Termin wünschen. Beim Annehmen prüft die App, ob bis dahin Platz ist, und schlägt den Termin unter **Fertig bis** vor. Ins Projekt kommt er, wenn du ihn setzt. In der Pforte sehen Gäste diesen Tag nicht, nur den Stand ihres Wunschs.
- **Gäste-Link** je Projekt: Seite `/a/…`, ohne Anmeldung nur Name, Stand, Termin, Fortschritt.
- **Angebot, Rechnung und Buchhaltung** (`invoicing`): Rechnungsangaben unter *Einstellungen › Rechnungen & Angebote › Rechnungsangaben* (Anschrift in Feldern, Steuernummer/USt-IdNr., § 19 UStG, IBAN mit Prüfung, Zahlungsziel) mit Prüfung der Pflichtangaben nach § 14 UStG (Kleinbetrag bis 250 € ohne Empfänger).

  Belege in Tabelle `invoices` (Rechnung 380, Stornorechnung und Gutschrift 381 mit Bezug), Nummernkreis `JJJJ-NNN` gemeinsam, nie doppelt; Inhalt beim Erstellen eingefroren (`invoices.data`). Nach Storno ist das Projekt wieder frei.

  Zahlungen in `payments` (auch Rückzahlungen), Status offen/teilbezahlt/überfällig/bezahlt/storniert/Erstattung offen, Rechnungsausgangsbuch *Mehr › Rechnungen & Mahnungen* mit CSV. XRechnung 3.0 (UBL) je Beleg: `GET /api/invoices/<id>/xml`.

  Kundennummer `K0001` …, Kundenkarte mit Feldern für Anschrift, E-Mail, USt-IdNr., Leitweg-ID. Jahresliste zählt Einnahmen nach Zahlungseingang.
- **Verbrauch je Person:** „Für wen“ im Druck.
- **Einnahmen und Ausgaben im Jahr** als CSV unter *Datensicherung & Export*. Das ist keine Steuerberatung.

### Komfort und Anbindungen

- **Monatsbericht** (`monthly_report`): am 1. des Monats ab 9 Uhr per Telegram, ntfy oder E-Mail (Drucke, Fehldrucke, Stunden, Filament je Material, Kosten, Modelle, gekaufte und leere Rollen, Ausgaben, bezahlte Aufträge, Lagerbestand). *Letzten Monat ansehen* / *Jetzt schicken* unter *Datensicherung & Export*.
- **Alles als ZIP** (`export`, nur Admin): Excel-Mappe (ein Blatt je Bereich) plus CSV (Semikolon, UTF-8) und LIESMICH.txt, ohne Zugangsdaten, Benutzer, Fotos, Druckdateien. Kein Ersatz für die Sicherung.
- **Eigene Startseite** (`home_page`): *Einstellungen › Konto & Benutzer › Meine Startseite*, je Benutzer.
- **Wandanzeige** (ab Werk aus): *Mehr › Wandanzeige* zeigt alle Drucker groß an der Wand. Ein Konto *Nur ansehen* reicht.
- **Werkstatt-Tablet** (`tablet`, Standard aus): *Mehr › Werkstatt-Tablet* zeigt Uhr, Drucker mit Fortschritt/Restzeit/Endzeit/Schicht/Temperaturen, optional Kamera, Fächer, nächste Drucke; alle 10 s neu, Bildschirm bleibt an, Vollbild.
- **Offline lesen und vormerken** (`offline`, Standard aus): zuletzt gesehene Seiten bleiben auf dem Gerät, unten „📴 Offline …“.

  Ist der Server weg, werden Buchungen (Rollen, Drucke, Einkauf, Kosten, Leerspulen …) auf dem Gerät vorgemerkt; ist er wieder da, fragt die App „Server wieder da: vorgemerkte Buchungen“ mit Haken zum Übernehmen oder Verwerfen. Einstellungen, Konten und Druckerbefehle werden nie vorgemerkt.

  Das **Lesen** ohne Verbindung braucht **HTTPS**, das Vormerken nicht.
- **Umsteiger-Assistent** (*Mehr › Umsteigen*): Spoolman, Excel-/Google-Tabelle, Bambu Handy, Zettel, andere App: Schritte zum Abhaken mit „Öffnen“-Knopf.
- **App-Schnellzugriffe:** App-Symbol lange drücken → Lager, Drucker, Druck erfassen, Warteschlange.
- **Statuskarte für HA:** *Einstellungen › Home Assistant › Statuskarte für HA*: den Text in HA unter *Karte hinzufügen › Manuell* einfügen.
- **Telegram-Gruppe** (`tg_group`, Standard aus): Bot in die Gruppe holen, dort `/gruppe` (nur vom eigenen Telegram-Konto), in der App unter *Benachrichtigungen › Telegram-Gruppe* bestätigen.

  In der Gruppe gehen nur /hilfe, /drucker, /bestand, /rolle, /ams, /warteschlange, /knapp, /wuensche (kein Kamerabild, keine Kosten, kein Protokoll, keine KI, keine Dateien); ausgewählte Meldungen zusätzlich in die Gruppe, ohne Knöpfe und Fotos (vorausgewählt: Druck fertig, Trocknen fertig, Druckerfehler, Druckwunsch, Monatsbericht).
- **Druckdatei per Telegram** (`tg_file`): `.gcode.3mf`, `.3mf`, `.gcode`, `.bgcode` bis 20 MB (Grenze von Telegram für Bots) an den Bot → Warteschlange. Nur aus dem eigenen Chat.
- **Sendungsverfolgung** (`shipments`, Standard aus): *Einkauf › Zulauf › 📅 Erwartet am / Sendung*. Der Paketdienst wird erkannt (DHL/Deutsche Post, DPD, Hermes, GLS, UPS, FedEx, Amazon, sonst Sammeldienst), ein Tipp öffnet seine Seite. Die App fragt selbst nichts ab.
- **Creality K1/K2 ohne Root** (`creality`, Standard aus): Typ „Creality K1 / K2 ohne Root“ unter *Einstellungen › Drucker*, nur IP. Liest, was die Original-Firmware auf Port 9999 sendet. Sie liest nur und holt keine Druckdatei; Kamera nur K1-Serie (MJPEG, Port 8080). Mit Root/Klipper lieber „Klipper (Moonraker)“. Nicht an echtem Gerät geprüft. Rückmeldungen sind willkommen.
- **Mehrere Fächer bei Klipper & Creality** (`multi_slot`, Standard aus): Happy Hare MMU, Toolchanger und Creality CFS wie eine Mehrfarb-Einheit (je 4 Fächer eine Einheit), Verbrauch je Fach. Bei Toolchangern Material in der App zuordnen.

### Home Assistant (Sensoren)

Layerholm kann seine Werte an Home Assistant schicken, zum Beispiel Lagerbestand, fällige Wartung, freien Speicher, Drucker und AMS-Fächer.

1. In Layerholm *Einstellungen › Home Assistant* öffnen und einschalten.
2. Den Weg wählen: **direkt** (Adresse und Zugangsschlüssel von Home Assistant eintragen, im Add-on bleiben beide leer) oder **MQTT** (ein Nachrichtendienst, der Vermittler heißt Broker: Adresse, Port, Benutzer, Passwort).
3. Speichern. Die Sensoren tauchen in Home Assistant von selbst auf. Das MQTT-Passwort bleibt bei Layerholm.

### Spoolman-Schnittstelle (Klipper, OctoPrint, OrcaSlicer)

Programme, die mit Spoolman arbeiten, können Rollen aus Layerholm lesen und Verbrauch zurückmelden.

1. In *Einstellungen › Spoolman-Schnittstelle* einschalten. Wenn du willst, erlaubst du nur bestimmte IP-Adressen.
2. Trag im anderen Programm als Spoolman-Adresse die Adresse deiner App ein.

**Achtung:** Diese Schnittstelle hat keine Anmeldung, weil Spoolman-Programme keine kennen. Sie gilt nur im Heimnetz. Verbrauch bucht die App gesammelt einmal pro Minute. Bucht sie den Druck schon selbst (gleiche Drucker-Adresse), ignoriert sie die Meldung, damit nichts doppelt abgezogen wird.

### NFC-Aufkleber (Deckel und Fächer)

- *Einstellungen › Funktionen › NFC-Aufkleber* einschalten.
- **Drucken:** Im Dialog *QR-Codes* den Haken „📶 Mit Aussparung für NFC-Aufkleber“ setzen. Deckel bekommen innen eine Fläche mit 0,5 mm Rand für einen Aufkleber Ø 25 mm, Fach-Clips hinten eine 0,5 mm tiefe Aussparung (Clips sind dann 30 mm breit, der QR-Code wird größer).
- **Beschreiben:** Auf den Aufkleber kommt derselbe Link wie im QR-Code. *Mehr › Etiketten, QR-Deckel & NFC › 📶 NFC-Aufkleber*: Deckel-Nummer oder Fach-Code eingeben, Link kopieren und mit der App **NFC Tools** schreiben (Schreiben › Datensatz › URL). Nicht sperren. Auf Android mit Chrome geht es über HTTPS auch direkt in der App („📶 Auf Aufkleber schreiben“).
- **Benutzen:** Handy an den Deckel oder das Fach halten: Das öffnet Rolle bzw. Fach, auf Android und iPhone, ohne extra App.
- **Fremde Chips** (z. B. der Bambu-Chip in der Rolle) haben keinen Link. Die liest die Waage oder der NFC-Knopf mit den Funkwellen oben in der Titelleiste (Android, HTTPS). Die App fragt dann einmal, zu welcher Rolle er gehört. Liste und Löschen unter *Mehr › Etiketten, QR-Deckel & NFC › 📶 NFC-Aufkleber*.
- Hitzefeste Deckel (901+): Normale Aufkleber vertragen das Trocknen über ~70 °C oft nicht. Dort hitzefeste NFC-Tags nehmen.

### Waage (ESP32)

- Die Waage läuft beim Entwickler. Mit Firmware 2.8 wiegt er dort Rollen ohne Chip. Das Wiegen mit Chip ist mit dieser Fassung noch nicht geprüft. Mit Firmware 2.7 liest die Waage NFC-Chips, wiegt und bucht im Alltag.
- **Selbst bauen:** Unter *Mehr › Waage selbst bauen* findest du Stückliste, Bauschritte, Druckteile, Lötplan und Firmware. Die Nachbau-Fassung ist noch nicht an einem echten Gerät geprüft. Bei einem Docker-Bau direkt aus dem Klon fehlen diese Dateien, die Seite führt dann zum Ordner im Repository.
- *Einstellungen › Funktionen › Waage* einschalten. Unter *Einstellungen › Waage* steht der **Schlüssel**, den die Waage mitschickt.
- Die Waage schickt `POST /api/scale` mit Kopfzeile `X-Scale-Key` und z. B. `{"grams": 1234.5, "uid": "04A1B2…", "url": "http://…/R/7"}`. Die App erkennt die Rolle (Link vom Aufkleber oder zugeordneter Chip), zieht die Leerspule ab und antwortet mit `line1`/`line2` fürs Display und der Farbe der Rolle.
- Standard: Messung erscheint unter *Letzte Messungen* und wird mit *Übernehmen* gebucht. Mit Haken „Rest sofort übernehmen“ bucht die App direkt.
- Die Konfiguration für das Display-Board (ESPHome) und die Anleitung liegen im Ordner `scale/` und in der App unter *Mehr › Waage selbst bauen*. Die Waage schickt die Chip-Nummer (`uid`) und bei beschriebenen Aufklebern zusätzlich den Link (`url`). Mit dem Link erkennt die App die Rolle auch ohne Zuordnung.
- **Erweiterte Waage (Stufe 2)** (*Einstellungen › Waage*, ab Werk aus): Die Waage zeigt die Rollen zum Wählen (ohne Chip), seitenweise zu je 8: erst alle angebrochenen (zuletzt gewogene oben, dann nach Name), danach die neuen, bucht ihre eigene Messung der letzten 10 Minuten selbst, bietet bei unbekannter Leerspule Gewichte zur Auswahl an und zeigt den Verbrauch seit der letzten Messung.

  Messungen ohne Rolle werden dann nicht mehr protokolliert.

  Wählst du an der Waage eine Rolle und liegt ein Chip (`uid`) oder Deckel (`url`) auf, der noch zu keiner Rolle gehört, ordnet die App ihn dieser Rolle zu (Antwort `assigned: true`), mit den Prüfungen von „Deckel zuordnen“ (Nummer erzeugt, hitzefest, Rolle ohne anderen Deckel); gehört er schon einer anderen Rolle, hängt sie nichts um und zeigt „… gehört zu …“ auf dem Display.

  Im Änderungsprotokoll steht „Waage hat … zugeordnet“. Der Geräteschlüssel darf dafür nur diese Wege: `POST /api/scale/recent` (mit `offset` für die nächste Seite), `POST /api/scale/pending` und `POST /api/scale/<Messung>/book`. Kunden, Einstellungen, übriges Lager und Adressen bleiben für ihn zu. Die Firmware nutzt diese Wege.

  Belegt ist an einer echten Waage nur das Blättern durch die Rollen (Firmware 2.6). Den Rest dieses Absatzes hat noch niemand dort geprüft.

  Unter *Einstellungen › Waage* gibt es den Schalter **Eigener Schlüssel für den Chip-Leser** (ab Werk aus): Dann gilt der Leser-Schlüssel nur am Chip-Leser und der Waagen-Schlüssel dort nicht mehr; ohne den Schalter teilen sich beide einen Schlüssel.

  Bei einer unplausiblen Messung zeigt die Waage hinter der Rolle „nicht gebucht“: mehr als 110 % des Nenngewichts oder mehr als 30 g unter dem Leergewicht (die Spule fehlt).

  Mehr als 120 Anfragen pro Minute mit demselben Schlüssel beantwortet die App mit 429. Im Änderungsprotokoll stehen die Buchungen der Waage als „Waage hat … gebucht“ mit dem Benutzer „Waage“.
- **Mit Waage wiegen** (*Einstellungen › Waage*, Haken „Rest mit Waage wiegen“, ab Werk an): Im AMS-Menü einer Rolle gibt es neben „Restgewicht anpassen“ den Knopf „Mit Waage wiegen“. Er erscheint nur, wenn die Funktion Waage an ist und sich mindestens eine Waage gemeldet hat. Bei mehreren Waagen wählst du eine.

  Danach legst du die Rolle auf. Die Waage schickt ein stabiles Gewicht, die App zieht die Leerspule ab wie beim normalen Wiegen und zeigt das Ergebnis. Erst „Als Rest speichern“ setzt den Rest. Auch mit „Rest sofort übernehmen“ bucht die App hier nie von selbst.

  Die 2 Minuten im Fenster sind nur eine Frist: Kommt in dieser Zeit kein Gewicht oder tippst du auf „Abbrechen“, endet das Wiegen, und die App speichert nichts. Einen Deckel oder Chip brauchst du ab Firmware 2.8 der Waage nicht: Die Waage fragt bei der App nach, ob sie auf ein Gewicht wartet, und schickt es dann auch ohne Chip.

  Mit älterer Firmware schickt die Waage ohne Chip nichts von selbst. Tippe dann an der Waage auf „Rolle wählen“ und wähle dieselbe Rolle (dafür muss die „Erweiterte Waage (Stufe 2)“ an sein).

  Damit die Waage nachfragen kann, darf der Geräteschlüssel `POST /api/scale/pending` auch dann aufrufen, wenn nur „Rest mit Waage wiegen“ an ist. Liegt einer auf der Waage, der zu einer anderen Rolle gehört, zählt er: Die App schreibt „Deckel gehört zu Rolle X, ich buche auf Rolle X“ und bucht nach deiner Bestätigung auf X.

  Fehlt das Leerspulengewicht oder ist das Gewicht unplausibel, speichert die App nichts. Eine offene Marke „bitte wiegen“ erledigt sich wie beim normalen Wiegen, sobald der neue Rest höher ist als der alte.

  Mehrere Waagen unterscheidet die App am Feld `scale` (Name, höchstens 32 Zeichen) in der Messung; ohne Namen heißt die Waage „Waage“. Die Rolle „Nur ansehen“ darf weder starten noch speichern. **An echter Waage ungeprüft.** Die Firmware sendet das Feld `scale` noch nicht.
- **Lager-Wiegen** (zusätzlicher Schalter): Wer eine Rolle „Zurück ins Lager“ legt, kann dort den Haken „Wiegen“ setzen. Die Waage wartet dann 15 Minuten auf genau diese Rolle, die App trägt das Gewicht ein und die Waage zeigt den Lagerort.

---

## 5. Datensicherung

- **Speicherplatz:** *Einstellungen › Speicherplatz* zeigt freien Platz und was wie viel braucht. Die App prüft stündlich. Druckdateien, die seit über 30 Tagen im Archiv liegen, entfernt sie aus dem Druckordner. Das Archiv hält sie unter 2000 MB und löscht die ältesten zuerst.

  Hast du weniger als 1000 MB frei („Warnen ab“), meldet sie sich und räumt auf. Unter „Mindestens frei“ (300 MB) keine neuen Druckdateien, Uploads, Fotos, Archivkopien und Sicherungen mehr; notfalls werden Kamerafotos > 180 Tage und ältere Sicherungen gelöscht (3 neueste bleiben). Datenbank nie.
- **Festplatte vergrößern (Proxmox):** vorher prüfen, ob `local-lvm` genug frei hat, Backup machen. Container › *Ressourcen* › *Root-Disk* › *Volume-Aktion › Größe ändern* › Größenzuwachs z. B. `4` (GiB, wird dazugerechnet). Oder auf dem Host: `pct resize <CT-ID> rootfs +4G`. Geht im laufenden Betrieb, das Dateisystem wächst mit; prüfen im Container mit `df -h /`. Verkleinern geht nicht.

- **Proxmox:** *Rechenzentrum → Backup → Hinzufügen*, den Container auswählen, z. B. täglich. Damit ist alles gesichert.
- **App:** legt jede Nacht eine Kopie der Datenbank an und behält sie gestaffelt (Vorgabe: 7 Tage, 4 Wochen, 12 Monate, einstellbar unter *Einstellungen › Datensicherung & Export*).

  Die Pakete von Hand heißen `layerholm-media-…tar` (Medienpaket), `layerholm-complete-…tar` (Komplettsicherung) und `layerholm-migration-…tar` (Umzugspaket, mit `-database-only` nur die Datenbank). Dort kannst du jede Kopie und die aktuelle Datenbank herunterladen oder mit **Zurückspielen** wiederherstellen.

  Vorher wird der aktuelle Stand automatisch gesichert („Stand vor dem Zurückspielen“), damit man das wieder umkehren kann. Was beim Zurückspielen **aktuell bleibt:** Konten, Zugänge und Schlüssel, alle Rechnungen, Zahlungen und Mahnungen (Rechnungsnummern laufen weiter) sowie Projekte und Kunden, zu denen es eine Rechnung gibt.

  Zurück kommen Lager, Drucke und alles Übrige. Kommt die Sicherung von einem anderen Gerät, ist danach die NAS-Kopie aus, bis du sie wieder einschaltest. **Jetzt sichern** ersetzt das heutige Paket; das bisherige (z. B. von 3 Uhr) bleibt bis zur nächsten Sicherung als `layerholm-JJJJ-MM-TT-HHMM.tar` in der Liste.
- **Sicherung prüfen** (Funktion `backup_test`, Standard an): einmal pro Woche wird die neueste nächtliche Sicherung in eine Kopie eingespielt, nur lesend geöffnet und geprüft (Datei heil, Tabellen da, Zahlen plausibel gegenüber dem laufenden Stand).

  Ist sie kaputt: Meldung („Sicherung fehlgeschlagen oder beschädigt“) und sofort eine neue Sicherung, die ebenfalls geprüft wird; ältere bleiben. Anzeige und „🔍 Jetzt prüfen“ unter *Einstellungen › Datensicherung & Export*.
- **Sicherungen verschlüsseln** (*Einstellungen › Datensicherung & Export*): Du legst einmal ein Passwort fest (mindestens 10 Zeichen); danach bekommst du einen **Wiederherstellungscode**, der nur einmal erscheint.

  Die Einrichtung fragt danach, der Schritt lässt sich überspringen, dann liegen die Sicherungen im Klartext und die Übersicht warnt. Die Nachtsicherung braucht das Passwort nicht, nur Zurückspielen und Umzug.

  **Passwort und Code weg = Sicherung weg:** Die App speichert beides nicht, und niemand kann die Pakete ohne eins davon öffnen. Bewahre beides getrennt von Layerholm auf (Passwortmanager, Code ausgedruckt).

  **Was schon da ist, bleibt offen:** Pakete und `before-…`-Dateien (früher `vorher-…`) von vor dem Einschalten bleiben unverschlüsselt liegen, im Ordner `backups` des Datenordners (Linux `/var/lib/layerholm/backups`, Windows `C:\ProgramData\Layerholm\backups`, Docker `data/backups`) und auf dem NAS-Ziel.

  Nach dem Einschalten zeigt *Einstellungen › Datensicherung & Export* im Abschnitt Verschlüsselung, wie viele unverschlüsselte Pakete noch im Ordner `backups` liegen (Anzahl, Größe, ältestes Datum).

  Der Knopf „Unverschlüsselte Pakete löschen“ entfernt sie nach einer Rückfrage; er löscht nur Pakete von Layerholm im Ordner `backups`, nie verschlüsselte, nie das Belegarchiv, und lässt Stände für den Rückweg, Stände vor dem Zurückspielen aus den letzten 7 Tagen und das Medienpaket liegen, bis ein verschlüsseltes da ist.

  Auf dem NAS-Ziel löschst du selbst. Die Liste unter *Einstellungen › Datensicherung & Export* markiert sie mit „NICHT verschlüsselt“. Ist die Verschlüsselung an, lassen sich Klartext-Pakete nur nach einer Warnung und einer zweiten Bestätigung zurückspielen (die Liste kennzeichnet sie).

  „Alles zurücksetzen“ ohne „Einstellungen behalten“ verlangt dann den Haken „Verschlüsselung der Sicherungen ausschalten“.

  **Umzugspaket einspielen** und die NAS-Wiederherstellung fragen bei einem Klartext-Paket genauso nach. Die Home-Assistant-Kopie lehnt es bei aktiver Verschlüsselung ab: Schalte dafür vorher die Verschlüsselung aus. Die Nachtsicherung nimmt nur neue oder geänderte Belege mit.
- **Schlüssel der Verschlüsselung unbrauchbar:** Fehlt der Schlüssel oder ist er beschädigt, schreibt Layerholm keine Sicherung und legt nie eine unverschlüsselte an. Zurückspielen und „Alles zurücksetzen“ bleiben dann gesperrt.

  Die Meldung nennt zwei Auswege: unter *Einstellungen › Datensicherung & Export* die Verschlüsselung mit einem neuen Passwort neu einrichten oder bewusst ausschalten. Braucht der Start einen Stand für den Umstieg auf die englischen Namen, startet Layerholm in diesem Zustand nicht und erreichst du die Oberfläche nicht.

  Dann schaltest du die Verschlüsselung auf der Kommandozeile aus. Der Befehl `--encryption-off` tut dasselbe wie der Knopf „Verschlüsselung bewusst ausschalten“ und trägt dasselbe ins Protokoll ein. Er wirkt nur bei unbrauchbarem Schlüssel; bei gutem Schlüssel lehnt er ab, dann schaltest du in der Oberfläche mit Passwort aus.

  Die Abbruchmeldung beim Start nennt den Befehl mit den Pfaden deiner Installation. Hilfe: `--encryption-off --help`. Neue Sicherungen liegen danach im Klartext, ältere verschlüsselte öffnest du weiter mit ihrem Passwort. Richte die Verschlüsselung danach neu ein.
  - Linux und Proxmox (als root): `systemctl stop layerholm`, `set -a; . /etc/default/layerholm; set +a`, `runuser -u layerholm -- node /opt/layerholm/server.js --encryption-off`, `systemctl start layerholm`.
  - Windows (PowerShell als Administrator): `Stop-Service Layerholm`, `$env:DATA_DIR = 'C:\ProgramData\Layerholm'`, `& 'C:\Program Files\Layerholm\runtime\node.exe' --disable-warning=ExperimentalWarning 'C:\Program Files\Layerholm\app\server.js' --encryption-off`, `Start-Service Layerholm`. Auf Windows 11 geprüft.
  - Docker (im Ordner mit der `docker-compose.yml`): `docker compose run --rm -e GATEWAY_ENABLED=0 layerholm node server.js --encryption-off`, danach `docker compose up -d`. Auf Debian 12 mit Docker geprüft.
  - Home Assistant: im Container des Add-ons `docker exec -it $(docker ps -qf 'name=_layerholm$') node server.js --encryption-off` (der Befehl findet den Container selbst), danach das Add-on neu starten. Unter Docker ist er geprüft, im Add-on bisher nur der Aufruf der Hilfe mit `--encryption-off --help`.
- **Belegarchiv und Verschlüsselung:** Das Belegarchiv (Belege, Rechnungen, Kunden-CSV) bleibt lesbar, auch bei eingeschalteter Verschlüsselung. *Einstellungen › Datensicherung & Export* sagt im Abschnitt „Sicherungspakete verschlüsseln“, wo es liegt.
- **Platte voll beim Verschlüsseln:** Gelingt es nicht, einen Stand zu verschlüsseln (vor Update, Umstieg, Rückweg, Zurückspielen, Zusammenführen der Sorten), bricht der Vorgang ab. Layerholm löscht den unverschlüsselten Zwischenstand, nennt die Ursache und lässt die laufende Fassung unverändert.

  Es entsteht nie eine Klartext-Datei. Beim Umstieg und beim Rückweg bleibt die Datenbank, wie sie war; beim Zusammenführen der Sorten läuft der Start ohne das Zusammenführen weiter, der nächste Start versucht es wieder.
- **Aufräumen mit Auswahl** (*Einstellungen › Speicherplatz*): je Art (Zeitraffer, Fotos, Druckarchiv, Druckdateien, Warteschlange, Sicherungen) eine Liste mit Häkchen und dem Filter „älter als …“. Gelöscht wird nur, was du ausdrücklich wählst, nach Rückfrage und mit Eintrag im Protokoll.

  Belege, Rechnungen und Wunsch-Fotos sind nicht wählbar; die neuesten drei Nachtsicherungen und der neueste „Stand vorher“ bleiben immer.
- **Papierkorb:** Gelöschte Rollen, Eingänge, Drucke, Lagerorte, Einkaufszettel-Einträge usw. bleiben 30 Tage unter *Mehr → Papierkorb* und lassen sich zurückholen. Endgültig löschen und den Papierkorb leeren kann nur ein Admin. Direkt nach dem Löschen gibt es unten kurz den Knopf **Rückgängig**. Spielst du danach eine ältere Sicherung zurück, in der Zurückgeholtes noch fehlt, steht es wieder im Papierkorb.
- Die Daten liegen im Container unter `/var/lib/layerholm/` (Datenbank, `backups/`, `printfiles/`).
- **Datenbank beschädigt** (z. B. nach einem Stromausfall auf SD-Karte oder NAS): Die App legt die Datei beim Start als
  `layerholm.corrupt-<Zeit>.db` beiseite, löscht nichts und startet leer mit der Einrichtungsseite. Dort **kein neues Konto
  anlegen**, sondern **📦 Daten einspielen** und die neueste Datei aus `backups/` wählen (oder **🗄 Aus Sicherung auf dem NAS
  wiederherstellen**). Danach mit dem bisherigen Konto anmelden. Die beiseitegelegte Datei kann ein Fachmann notfalls noch auslesen.

---

Notizen für Entwickler (Aufbau des Codes, Routen, einzelne Bereiche) stehen in [CONTRIBUTING.md](https://github.com/layerholm/layerholm/blob/main/CONTRIBUTING.md) und in `docs/` im Hauptordner des Projekts.

## Wer hält die Pakete aktuell

install.sh installiert die Pakete, aber es aktualisiert sie nicht. Layerholm selbst aktualisierst du mit install.sh (Abschnitt 6). Alles andere kommt von Debian:
Node.js, Samba, Caddy, ClamAV, Tesseract. Richte dafür die automatischen Sicherheitsupdates ein:

```
apt-get install unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades
```

Danach installiert Debian Sicherheitsupdates von selbst. Läuft `clamav-freshclam` (mit der Gast-Pforte), lädt es neue Virensignaturen von selbst. Die Texte zu den Druckerfehlern (HMS) holt die App wöchentlich, wenn ein Bambu-Drucker eingetragen ist. Auch die Filament-Datenbank lädt sie nur bei Bedarf. Eine neue Installation verbindet sich von selbst nur, um nach neuen Versionen zu suchen.
Sind die Fehlertexte älter als 30 Tage, zeigt *Mehr › Status* einen gelben Hinweis. Die Virensignaturen werden dort nach 3 Tagen gelb und nach 14 Tagen rot.
Die App installiert nichts selbst.

## 6. Update einspielen

So aktualisierst du, je nach Weg. Die Befehle tippst du in ein Eingabefenster auf dem Rechner, auf dem Layerholm läuft.

| Du hast | So geht’s |
| --- | --- |
| **Windows** | Vorher sichern (*Einstellungen › Datensicherung & Export › Umziehen*). Neue `Layerholm-Setup.exe` herunterladen und doppelklicken. Deine Daten bleiben. |
| **Linux, Proxmox** | Vorher sichern (Proxmox: Container › *Backup*). Neues `layerholm.tar.gz` in den Container kopieren wie in Schritt 2, dort `tar -xzf layerholm.tar.gz` und `bash layerholm/install.sh`. |
| **Docker, NAS** | Die bisherige Fassung merken und dann laden ([Schritte](#zurück-zur-vorigen-fassung--docker)). |
| **Home Assistant** | Erst eine Sicherung des Add-ons machen, dann auf der Add-on-Seite **Aktualisieren**. |

Danach schließt du die App auf dem Handy ganz und öffnest sie neu.

### Linux und Proxmox im Einzelnen

**Vorher in Proxmox ein Backup des Containers machen** (Container anklicken → *Backup → Jetzt sichern*).

Neue Version wie in Schritt 2 kopieren und entpacken, dann wieder `bash layerholm/install.sh`. Deine Daten bleiben erhalten, neue Felder und Tabellen werden beim Start automatisch ergänzt. Den Import-Befehl **nicht** erneut ausführen.

Den Befehl zum Laden und Einspielen zeigt dir auch die App: Fenster *Update verfügbar* › *So installierst du*. Er prüft die Prüfsumme der Datei, wenn GitHub eine liefert. **Noch nicht geprüft:** dieser Befehl und die Anzeige auf echten Proxmox-, Docker-, Home-Assistant- und Windows-Installationen.

### Updates auf Klick einspielen (Linux/Proxmox, ab Werk aus)

**Geprüft** in einem Proxmox-Container mit Debian 12, noch nicht auf einem Raspberry Pi und nicht mit einem echten Release von GitHub. Mit dem Update-Helfer spielt *Jetzt installieren* die neue Version selbst ein. Die App läuft weiter ohne besondere Rechte. Sie legt nur den Namen der Version in eine Datei, den Rest macht ein eigener Dienst mit allen Rechten.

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

**Testest du gerade das Verkaufen?** Beende den Testmodus vor einem Rückweg (Handbuch, Kapitel 16). Ältere Versionen zeigen Testrechnungen sonst wie echte. Der Rückweg unter Linux, Proxmox und Windows löscht die Testdaten selbst, unter Docker und Home Assistant passiert das nicht.

### Wenn die neue Fassung nicht startet (Linux/Proxmox)

**Meist musst du nichts tun.** Startet die neue Fassung nicht, holt `install.sh` die alte selbst zurück und sagt das im Fenster.

**Läuft die neue Fassung, du willst aber die alte zurück:**

1. Wechsle in den Ordner, in dem du das Paket entpackt hast (meist `cd /root`).
2. Tippe `bash layerholm/install.sh --rollback`.
3. Warnt das Skript, dass dabei Daten von nach dem Update verloren gehen, lies die Warnung. Nur wenn du das willst, tippst du `bash layerholm/install.sh --rollback --yes`.

#### Einzelheiten

`install.sh` prüft den Start selbst, in zwei Stufen:

1. **Vorprobe:** Vor dem Tausch startet das Skript die neue Fassung kurz mit leerer Datenbank auf einem freien Port, während die bisherige weiterläuft. Startet sie nicht (fehlende Datei, Syntaxfehler, zu altes Node), bricht das Update ab, nichts wird verändert, und die Fehlerzeilen stehen im Terminal. Abschalten nur im Notfall: `NO_PROBE=1 bash layerholm/install.sh`.
2. **Start-Prüfung:** Nach dem Austausch wartet das Skript bis zu 60 Sekunden, bis der Dienst aktiv ist und die Prüfseite `/health` zweimal hintereinander antwortet. Danach beobachtet es den Dienst noch 30 Sekunden im Dauerbetrieb (`STABLE_SECONDS=30`, mit `0` entfällt das).

   Sonst holt es **die bisherige Fassung selbst zurück**, startet sie, schreibt `FEHLER: Die neue Fassung läuft nach 60 s nicht …` und endet mit Rückgabewert 1 (das Zeichen für „fehlgeschlagen“). Bricht deine SSH-Sitzung mitten im Update ab, rollt das Skript ebenfalls zurück.

   Die verworfene Fassung bleibt unter `/opt/layerholm.failed` liegen (nur die jüngste), das Dienstprotokoll des Fehlstarts unter `/var/log/layerholm-update-fehler.log`. Die alte Fassung läuft dann wie vor dem Update, das neue ist nicht eingespielt.

   Auch nach einem Abbruch oder bei voller Platte läuft wieder die alte Fassung, und `--rollback` führt dann zu der Version davor. Was das Skript ab dem ersten Anhalten der Dienste ausgegeben hat, steht in `/var/log/layerholm-install.log` (nur für root).

   Wartezeit ändern: `PROBE_SECONDS=120 bash layerholm/install.sh` (langsamer Pi).

Nach einem geglückten Update bleibt die bisherige Fassung in `/opt/layerholm.previous` liegen (bis zum nächsten Update). Spielst du dieselbe Fassung ein zweites Mal ein, bleibt die vorige unverändert, `--rollback` führt dann weiter zur echten Vorgängerin.

Fassungen bis Dezember 2026 nannten die Ordner neben `/opt/layerholm` anders (`.vorige`, `.fehlgeschlagen`). Das neue Skript findet sie und benennt sie um. Gehst du auf eine solche Fassung zurück, bekommt der Ordner der vorigen Fassung wieder den alten Namen, damit ihr Skript ihn findet.

`--rollback` funktioniert auch, wenn in `/etc/default/layerholm` ein `HOST=` steht. Wenn die neue Fassung zwar läuft, du aber lieber zurück willst, genügt im entpackten Paketordner:

```bash
bash layerholm/install.sh --rollback
```

Kennt die vorige Fassung die englischen Namen nicht (alle Stände vor dem 15.12.2026), geht mit dem Programm auch der Datenstand zurück. Das Skript warnt dann mit dem Zeitpunkt der Kopie und ändert ohne `--yes` nichts.

Mit `bash layerholm/install.sh --rollback --yes` spielt es die Datenbank von vor dem Update zurück, benennt die Ordner im Datenordner zurück (`printfiles` wird `druckdateien`, `library` wird `bibliothek`), stellt die alten Namen der Umgebungsvariablen in `/etc/default/layerholm` und `gateway.env` wieder her (Kopie `<Datei>.before-rollback`) und zieht den Pfad der Samba-Freigabe zurück.

**Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen). Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte. Der jetzige Stand bleibt als `backups/vorher-rueckweg-<Datum>.db` liegen, verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist.

Die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück; die Rechnungen bleiben dabei, wie sie sind. **Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen.

Lösche sie nach 90 Tagen: `find <Datenordner>/backups -maxdepth 1 \( -name 'vorher-update-*' -o -name 'vorher-rueckweg-*' \) -mtime +90 -delete`. Ist die Kopie von vor dem Update verschlüsselt, fragt das Skript nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen, oder du setzt `LAYERHOLM_BACKUP_PASSWORD`.

Ohne Passwort ändert es nichts. Schlägt ein Update fehl und rollt das Skript selbst zurück, geschieht dasselbe ohne Rückfrage; fehlt dabei das Passwort, bleibt die neue Fassung installiert, und die vorige startet nicht auf der umgezogenen Datenbank.

Sicherungen der neuen Fassung spielst du in der alten Fassung nicht zurück: Die alte Fassung meldet Erfolg, übernimmt aber die neuen Tabellen nicht, und es fehlen Daten.

Das tauscht die beiden Fassungen, startet den Dienst und meldet, ob er läuft. Noch einmal aufgerufen, geht es wieder vor. Ist die Gast-Pforte eingerichtet, tauscht es sie mit, legt ihre Dienstdatei zurück und prüft sie.

Hat die Pforte ihre Datenbank inzwischen auf ein neueres Schema gehoben, setzt der Rückweg sie vor dem Tausch auf das Schema der vorigen Pforte zurück (mit dem Programm der neuen Fassung, `server.js --names-back-for`); Gäste und Wünsche bleiben. Scheitert das, bleibt die neue Fassung installiert und die Meldung nennt den Grund.

Kennt die vorige Fassung die englischen Tabellennamen, aber noch nicht die englischen Werte (Stand vom 15.12.2026 bis zur Umstellung der Werte), setzt der Rückweg auch die gespeicherten Werte zurück (Rolle `workshop` wird `werkstatt`, Spulenstatus `opened` wird `angebrochen` und so weiter).

Das geschieht in einer Transaktion ohne Rückfrage und ohne Verlust; vorher liegt der Stand als `vorher-rueckweg-<Datum>.db` im Ordner `backups`. Ein späteres Update stellt die Werte wieder um.

**Die Datenbank** bleibt bei Fassungen nach dem 15.12.2026 wie sie ist. Neue Fassungen ergänzen sie nur (neue Tabellen und Felder), eine ältere Fassung startet damit in der Regel weiter. Für den Umstieg auf die englischen Namen gilt der Absatz oben.

Die Fassung kommt aus dem Release-Paket. Installierst du aus einem Klon (mit Git) oder aus dem ZIP der Quelltexte, bildet Layerholm sie aus Git oder aus dem Inhalt der Programmdateien, zum Beispiel `2026-12-24 (Quelltext 1a2b3c4d)`. Jeder geänderte Stand bekommt eine neue Fassung. Eine Meldung zu einer neuen Version kommt dort erst, wenn das Release von einem späteren Tag ist.

Beim ersten Start einer neuen Fassung sichert die App vorher den Datenbankstand (*Einstellungen › Datensicherung & Export › Stand vorher*, Name `before-update-<vorige Fassung>.db`, bis zum 22.12.2026 `vorher-update-<vorige Fassung>.db`; die letzten zwei bleiben, längstens 90 Tage, andere Stände verdrängen sie nicht, ein Neustart nach Absturz sichert nicht erneut).

Macht die alte Fassung mit der Datenbank Probleme, diesen „Stand vorher“ zurückspielen. Das Proxmox-Backup bleibt der sicherste Weg.

**API-Schlüssel nach einem Rückweg:** Neue API-Schlüssel beginnen mit `lh_`. Fassungen vor dem 23.12.2026 kennen sie nicht, Schlüssel mit `ds_` gelten in beiden. Hast du dich erst mit der neuen Fassung angemeldet, meldest du dich nach dem Rückweg neu an.

### Zurück zur vorigen Fassung – Windows

**Meist musst du nichts tun.** Startet die neue Fassung nicht, stellt das Setup die alte selbst wieder her.

**Du willst trotzdem zurück:**

1. Öffne im Startmenü **Layerholm Vorige Fassung wiederherstellen** und bestätige die Frage von Windows mit **Ja**.
2. Lies, was das Fenster anzeigt. Fragt es, ob du auf die andere Fassung wechseln willst, tippe `j`.
3. Warnt es, dass Daten von nach dem Update verloren gehen, und verlangt `JA`, tippe das nur, wenn du sicher bist.

#### Einzelheiten

Das Setup behält die bisherige Fassung als Ordner `app.old` im Installationsordner (meist `C:\Program Files\Layerholm`), statt sie zu löschen. Nach dem Dienststart wartet es bis zu 40 Sekunden auf die App.

Läuft sie nicht, stellt das Setup die bisherige Fassung selbst wieder her und zeigt eine Meldung; das Update ist dann nicht eingespielt.

Das Setup legt vor dem Kopieren die Marke `.setup-running` in den Ordner `app` und löscht sie danach: Bricht ein Update beim Kopieren ab, erkennt das nächste Setup den halben Ordner und stellt `app.old` wieder her.

Im stillen Modus (`/SILENT`) endet das Setup nach einem Rückroll mit Rückgabewert 10 (zurückgerollt, läuft), 11 (zurückgerollt, läuft nicht), 12 (Erstinstallation läuft nicht) oder 13 (nicht zurückgerollt, weil der alte Datenstand fehlt); 0 bedeutet in Ordnung.

**Geprüft** auf Windows 11 (Testrechner, nicht Dauerbetrieb): Update, Rückroll bei Startfehler (Rückgabewert 10, 12 und 13, mit und ohne Verschlüsselung), ein nachgestellter Abbruch beim Kopieren (Marke `.setup-running`) und der Rückweg mit dem Skript.

Das Protokoll des Dienstes steht in `logs` im Installationsordner, das Setup-Protokoll mit `Layerholm-Setup.exe /LOG=C:\Temp\setup.log`.

Läuft die neue Fassung, du willst aber zurück: Öffne im Startmenü **Layerholm Vorige Fassung wiederherstellen** (Windows fragt nach Administratorrechten).

Das Skript `rollback-windows.ps1` im Installationsordner zeigt beide Fassungen, fragt vor jeder Änderung nach, hält den Dienst an, tauscht `app` und `app.old`, startet den Dienst und prüft, ob die App antwortet. Derselbe Aufruf noch einmal geht wieder vor.

Beim nächsten Update ersetzt das Setup `app.old` durch die dann bisherige Fassung. Führst du dasselbe Setup noch einmal aus (zum Reparieren), bleibt `app.old` die Fassung davor. Von Hand, mit PowerShell als Administrator: `powershell -ExecutionPolicy Bypass -File "C:\Program Files\Layerholm\rollback-windows.ps1"`. Mit `-Check` zeigt es nur die Warnung, mit `-Yes` fragt es nicht nach.

Kennt `app.old` die englischen Namen nicht (alle Stände vor dem 15.12.2026), geht mit dem Programm auch der Datenstand zurück, wie bei `install.sh --rollback`. Das Skript warnt dann mit dem Zeitpunkt der Kopie und verlangt, dass du `JA` tippst.

Danach spielt es die Datenbank von vor dem Update zurück, benennt `printfiles` und `library` im Datenordner zurück und stellt in den Dienstdateien `layerholm-service.xml` und `layerholm-gateway-service.xml` die alten Namen der Umgebungsvariablen wieder her (Kopie `<Datei>.before-rollback`).

**Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen). Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte.

Der jetzige Stand bleibt als `backups\vorher-rueckweg-<Datum>.db` liegen (verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist); die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück; die Rechnungen bleiben dabei, wie sie sind.

**Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen.

Lösche sie nach 90 Tagen im Ordner `backups` des Datenordners (Windows: `Get-ChildItem backups\vorher-* | Where-Object LastWriteTime -lt (Get-Date).AddDays(-90) | Remove-Item`).

Ist die Kopie von vor dem Update verschlüsselt, fragt das Skript im Fenster nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen, oder du setzt vorher `LAYERHOLM_BACKUP_PASSWORD`.

Fehlt das Passwort oder scheitert das Zurückspielen, **tauscht das Skript nichts**, startet die neue Fassung wieder und nennt den Grund. Die Startmenü-Verknüpfung „Layerholm Bibliothek (Modelle)“ zeigt nach dem Zurückspielen ins Leere (der Ordner heißt wieder `bibliothek`), bis ein neues Setup läuft.

Dasselbe passiert, wenn ein Update nicht startet und das Setup selbst zurückrollt: Es ruft `rollback-windows.ps1 -Auto` vor dem Zurückbenennen auf, ohne Rückfrage.

Die Passwortfrage erscheint in einem Fenster; im stillen Lauf (`/SILENT`, `/VERYSILENT`) fragt das Setup nie (`-NoPrompt`, früher `-KeineFrage`), dort gilt `LAYERHOLM_BACKUP_PASSWORD`.

Wer das Werkzeug `names-rollback.js` selbst ohne Terminal startet, setzt `LAYERHOLM_NO_PROMPT=1` (oder `--no-prompt`); die Passwortfrage gibt sonst nach 120 Sekunden auf (`LAYERHOLM_PROMPT_TIMEOUT_S` ändert die Zeit).

Ohne Passwort bleibt die neue Fassung installiert, die Daten bleiben unberührt, und das Setup endet im stillen Modus mit Rückgabewert 13. Kennt `app.old` die Namen, ändert sich an den Daten nichts.

Diese Abläufe liefen auf Windows 11, auch mit eingeschalteter Verschlüsselung: ohne Passwort endet das Setup mit 13 und nichts geht verloren, mit Passwort klappt der Rückroll.

Bei einem Absturz des Setups mitten im Kopieren: das Setup einfach noch einmal ausführen, `app.old` bleibt dabei erhalten. Auch hier gilt für die Datenbank: *Einstellungen › Datensicherung & Export › Stand vorher*.

### Zurück zur vorigen Fassung – Docker

**So liest du diesen Abschnitt:** Zuerst kommt, was du **vor** jedem Update tust. Danach die Schritte zurück, wie sie für jede vorige Fassung ab dem 15.12.2026 gelten. Ältere Stände haben einen eigenen Unterabschnitt am Ende. Tipp die Befehle der Reihe nach ab, im Ordner mit der Datei `docker-compose.yml`.

Beim Update ersetzt Docker das Abbild `ghcr.io/layerholm/layerholm:latest`, ob du es holst (`pull`) oder selbst baust (`--build`). Ein kaputtes Update startet Docker wegen `restart: unless-stopped` immer wieder neu. Darum merkst du dir vorher die bisherige Fassung unter einem zweiten Namen.

**Steht in deiner bisherigen `docker-compose.yml` noch `image: layerholm:latest`** (so war es bei den frühen Fassungen), heißt dein Abbild `layerholm:latest`. Dann meldet `docker tag ghcr.io/…` „No such image“. Nimm in beiden Wegen stattdessen `docker tag layerholm:latest layerholm:vorige`.

**Gib `docker tag` nur einmal je neuer Fassung ein, vor dem ersten `pull` oder `--build`.** Wiederholst du das Update, etwa nach einem Abbruch oder zum Reparieren, lass die Zeile weg. Sonst merkt sich Docker die neue Fassung als vorige, und der Weg zurück ist verloren.

**Weg 1, fertiges Abbild.** Meldet Docker, dass du keinen Zugriff hast, ist das Paket noch privat. Dann melde dich einmal mit `docker login ghcr.io` an (Benutzer: dein GitHub-Name, Passwort: ein Token mit dem Recht `read:packages`). Das Laden des fertigen Abbilds ist noch nicht geprüft. Klappt es nicht, nimm Weg 2.

```bash
docker tag ghcr.io/layerholm/layerholm:latest layerholm:vorige
docker compose pull
docker compose up -d
```

**Weg 2, selbst bauen.** Neues Paket entpacken (den Datenordner `data` bzw. `daten` nie ersetzen, die Compose-Datei prüfen, siehe unten), dann:

```bash
docker tag ghcr.io/layerholm/layerholm:latest layerholm:vorige
docker compose up -d --build
```

Mit Compose v2 kannst du in beiden Wegen `up -d` durch `up -d --wait --wait-timeout 180` ersetzen. Das endet mit einem Fehler, wenn der Container nicht „healthy“ wird (der Test fragt `/health` ab; der erste Treffer kann bis zu 90 Sekunden dauern). Mit Compose v1 (`docker-compose`) fehlt `--wait`.

Dort prüfst du nach dem Start mit `docker-compose ps`, ob der Container „healthy“ meldet.

**Zurück, der Normalfall.** Du musst nichts abschreiben oder nachschlagen: Das Werkzeug liest selbst, was die vorige Fassung kennt. Deine Daten von nach dem Update bleiben erhalten.

1. Halte den Container an:

   ```bash
   docker compose stop
   ```

2. Hol das Programm der vorigen Fassung aus ihrem Abbild in den Ordner `vorige-app`:

   ```bash
   rm -rf vorige-app
   docker create --name layerholm-vorige layerholm:vorige
   docker cp layerholm-vorige:/app/. vorige-app
   docker rm layerholm-vorige
   ```

3. Prüfe, was nötig ist. Das ändert nichts:

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --values-back --previous /previous --check
   ```

   Steht da `Werte: nichts nötig` oder `Werte: zurücksetzen nötig`, mach bei Schritt 4 weiter. Steht da, die vorige Fassung sei älter als der 15.12.2026, geh zum Unterabschnitt „Stände vor dem 15.12.2026“. Steht da, es liege kein Programm darin, wiederhole Schritt 2.

4. Nur wenn du die Gast-Pforte benutzt (es gibt dann den Ordner `data/gateway`): Stell ihre Datenbank auf den Stand der vorigen Pforte. Gäste und Wünsche bleiben. Ist nichts zu tun, sagt der Befehl das.

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" --user 10100 -e GATEWAY_ENABLED=0 -e GATEWAY_DATA_DIR=/data/gateway layerholm node /app/gateway/server.js --names-back-for /previous/gateway
   ```

   Läuft die Pforte in einem eigenen Container (Dienst `guest-gateway`), nimm stattdessen:

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" --user 10100 -e GATEWAY_DATA_DIR=/data/gateway guest-gateway node /app/gateway/server.js --names-back-for /previous/gateway
   ```

5. Stell die gespeicherten Werte und Dateinamen zurück. Führe den Befehl auch aus, wenn Schritt 3 `nichts nötig` gemeldet hat: Er gibt den Fotos fertiger Drucke die Dateinamen der vorigen Fassung. Vorher legt er eine Kopie des jetzigen Stands im Ordner `backups` an, wenn er Werte ändert.

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --values-back --previous /previous
   ```

6. Setze das Abbild zurück, starte und räum den Ordner `vorige-app` weg. Danach kein weiteres `docker compose run` mit dem neuen Abbild.

   ```bash
   docker tag layerholm:vorige ghcr.io/layerholm/layerholm:latest
   docker compose up -d --no-build --force-recreate
   rm -rf vorige-app
   ```

Der Weg ist in Docker geprüft, unter Debian 12 mit `docker-compose` 1.29. Rollen, Drucke und Gäste waren danach alle noch da.

#### Stände vor dem 15.12.2026

Diesen Weg brauchst du nur, wenn Schritt 3 oben ihn nennt. **Zuerst die Daten, dann das Abbild.** Die vorige Fassung kennt die neuen Namen der Datenbank und der Ordner nicht.

Startest du sie auf der umgezogenen Datenbank, schaltet sie die Verschlüsselung der Sicherungen still ab, legt leere alte Tabellen neben die vollen, blendet dadurch Daten aus (zum Beispiel Zubehör-Bestand und Belegarchiv) und legt die alten Ordner leer neu an. Darum gehst du in dieser Reihenfolge vor. Die Schritte 3 und 5 brauchst du nur, wenn du die Gast-Pforte benutzt.

Das Abbild bleibt dabei noch das neue, denn das neue Abbild enthält das Werkzeug für den Datenstand.

1. Halte den Container an, im Ordner mit der `docker-compose.yml`:

   ```bash
   docker compose stop
   ```

2. Prüfe, was der Rückweg tut. Das ändert nichts und zeigt die Warnung mit dem Zeitpunkt der Kopie von vor dem Update (`backups/before-update-….db` mit der Datei `.names`, früher `.namen`; bei einem älteren Stand `backups/vorher-update-….db`).

   `--previous /tmp` sagt dem Werkzeug nur, dass die vorige Fassung die neuen Namen nicht kennt; `/tmp` ist ein beliebiger Ordner ohne `lib/db/names-migration.js`.

   `GATEWAY_ENABLED=0` verhindert, dass dabei die Gast-Pforte mitstartet:

   ```bash
   docker compose run --rm --no-deps -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --previous /tmp --check
   ```

3. Setze die Datenbank der Gast-Pforte zurück, **bevor** du den Datenstand zurückspielst, und nur wenn du die Gast-Pforte benutzt (es gibt dann den Ordner `data/gateway`; liegt er woanders als `/data/gateway`, setze `GATEWAY_DATA_DIR` entsprechend).

   Die Pforte hat ihre eigene Datenbank beim Update auf die neuen Namen umgestellt, die vorige Pforte startet damit nicht. Der Befehl bringt Datenbank und Dateien im Ordner auf den Stand der vorigen Pforte, ohne Verlust von Gästen oder Wünschen.

   Er läuft als Benutzer der Pforte (`--user 10100`): Der Ordner gehört ihm, ein Aufruf ohne `--user` meldet „permission denied“. Das Werkzeug fasst nur diesen Ordner an.

   ```bash
   docker compose run --rm --no-deps --user 10100 -e GATEWAY_ENABLED=0 -e GATEWAY_DATA_DIR=/data/gateway layerholm node /app/gateway/server.js --names-back-for /tmp
   ```

   **Läuft die Pforte in einem eigenen Container** (Dienst `guest-gateway`, Ordner `./gateway-data`), gilt der Befehl oben nicht: Er sähe den Ordner nicht und täte nichts. Nimm stattdessen:

   ```bash
   docker compose run --rm --no-deps --user 10100 -e GATEWAY_DATA_DIR=/data/gateway guest-gateway node /app/gateway/server.js --names-back-for /tmp
   ```

   Trag danach in der `docker-compose.yml` den alten Pfad im Container ein (`./gateway-data:/data/pforte`), sonst findet die vorige Fassung den Ordner nicht. Kopier außerdem `gateway-data/sync-schluessel.json` wieder in den Datenordner der App und gib bei `GATEWAY_KEY_FILE` diese Datei an. Schritt 5 entfällt.

4. Spiele den Datenstand zurück. **Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen).

   Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

   Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte. Nach dem Update gelöschte Gäste kommen nicht wieder, denn der Rückweg wendet die Löschliste auf den zurückgespielten Stand an.

   Der jetzige Stand bleibt als `backups/vorher-rueckweg-<Datum>.db` liegen (verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist); die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück.

   Das Werkzeug legt die Datenbank von vor dem Update an ihre Stelle und benennt die Ordner im Datenordner zurück (`printfiles` wird `druckdateien`, `library` wird `bibliothek` und so weiter, Tabelle im Abschnitt „Neue Namen der Ordner im Datenordner“).

   Ist die Kopie verschlüsselt, fragt es nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen. Ohne Terminal setzt du `-e LAYERHOLM_BACKUP_PASSWORD=…` hinter `--no-deps`. Ohne Passwort ändert es nichts.

   **Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen. Lösche sie nach 90 Tagen: `find data/backups -maxdepth 1 \( -name 'vorher-update-*' -o -name 'vorher-rueckweg-*' \) -mtime +90 -delete`.

   ```bash
   docker compose run --rm --no-deps -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --previous /tmp --yes
   ```

   Eine ältere Fassung kennt nur die alten Schalter `--vorige`, `--pruefen` und `--ja`. In der neuen gelten sie weiter und melden dann den neuen Namen. Brauchst du sie, weil das Abbild `layerholm` schon die alte Fassung ist: Ältere Fassungen kennen nur diese Namen.

   **Danach kein weiteres `docker compose run` mit dem neuen Abbild.** Der Start des neuen Abbilds benennt die Ordner im Datenordner wieder auf die neuen Namen, auch bei `run`. Ein Befehl nach diesem Schritt macht die Rückbenennung rückgängig, und die vorige Fassung legt dann leere alte Ordner neben die vollen neuen an.

5. Benenne den Ordner der Gast-Pforte zurück, wenn es ihn gibt (am Rechner, nicht im Container; das Werkzeug fasst ihn nicht an, weil er dem Benutzer `pforte` gehört). Der Ordner liegt in deinem Datenordner (Compose: `./data` oder `./daten`):

   ```bash
   mv data/gateway data/pforte
   ```

   Gibt es `data/pforte` schon, weil die vorige Fassung bereits einmal lief, benenne diesen Ordner zuerst um (`mv data/pforte data/pforte-leer`). Sonst landet `data/gateway` darin, und die Pforte startet ohne deine Gäste.

6. Setze das Abbild zurück und starte:

   ```bash
   docker tag layerholm:vorige ghcr.io/layerholm/layerholm:latest
   docker compose up -d --no-build --force-recreate
   ```

Den Datenordner selbst nie ersetzen oder löschen. Auf Synology und anderen NAS geht dasselbe über den Container Manager: das Abbild `layerholm:vorige` bleibt dort in der Abbildliste liegen; die Befehle führst du in einem SSH-Fenster aus.

**Auf Debian 12 mit Docker geprüft** (Release-Paket, Update und Rückweg auf einen Stand vor dem 15.12.2026, auch mit Verschlüsselung). Auf Synology und anderen NAS ist der Weg nicht geprüft, ebenso wenig auf ARM.

Hast du das Abbild schon zurückgesetzt und die vorige Fassung gestartet, ohne diese Schritte: Halte sie an, starte wieder das neue Abbild (es räumt die leeren alten Tabellen weg und legt gefüllte als `…_aside_<Datum>` beiseite, es geht nichts verloren) und gehe dann den Weg oben. Auch hier gilt für die Datenbank: *Stand vorher*.

### Zurück zur vorigen Fassung – Home Assistant

Das Add-on meldet dem Supervisor eine Watchdog-Adresse. Startet er das Add-on bei einem Ausfall neu, hängt das am Schalter *Watchdog* auf der Add-on-Seite. Schalte ihn ein, er ist ab Werk aus. Einen automatischen Rückweg auf die vorige Fassung gibt es hier nicht.

**Vor jedem Update** in Home Assistant eine Sicherung des Add-ons machen (*Einstellungen › System › Sicherungen › Sicherung erstellen › Teilsicherung › Layerholm*). Macht das Update Probleme: *Sicherungen › diese Sicherung › Layerholm wiederherstellen*. Das setzt Add-on-Version und Daten auf den Stand der Sicherung zurück.

Die eigenen Sicherungen der App (Nachtpakete, „Stand vorher“) sind danach weg, ältere Stände liegen nur noch auf dem NAS (siehe `DOCS.md` des Add-ons).

## Layerholm entfernen (Linux und Proxmox)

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
| `/var/lib/layerholm-gateway` | die Gast-Pforte, install.sh legt Ordner und `gateway.env` an | seit der Gast-Pforte | wie der Datenordner |
| `/etc/default/layerholm` | install.sh (Einstellungen, später `SMB_PASSWORD`, `GATEWAY_URL` und `GATEWAY_KEY_FILE`) | erste Installation | `--remove` löscht sie, `--keep-data` lässt sie liegen |
| `/etc/systemd/system/layerholm.service` | install.sh bei jeder Installation und jedem Update | erste Installation | `--remove`; beim Update liegt die alte Datei kurz als `/opt/layerholm.service.old` |
| `/etc/systemd/system/layerholm-gateway.service` | install.sh, nur wenn sich die Datei im Paket geändert hat | seit der Gast-Pforte (bis 16.12.2026 hieß sie layerholm-pforte.service; install.sh stellt sie beim Update um) | `--remove` |
| `/etc/samba/smb.conf` | install.sh hängt den Abschnitt `[druckdateien]` an, nur wenn Port 445 frei ist und `NO_SAMBA` nicht gesetzt ist | erste Installation | `--remove` nimmt den Abschnitt heraus und legt `smb.conf.before-remove` an |
| `/etc/caddy/Caddyfile` | install.sh, nur mit `WITH_PROXY=1` und nur wenn das Kennzeichen `layerholm-proxy` fehlt; die alte Datei bleibt als `Caddyfile.orig` | seit WITH_PROXY | `--remove` legt `Caddyfile.orig` zurück |
| `/etc/clamav/clamd.conf` | install.sh setzt einzelne Werte, wenn clamd da ist (Sofortscan der Pforte) | seit der Gast-Pforte | von Hand: `LocalSocketMode`, `StreamMaxLength`, `MaxFileSize`, `AlertExceedsMax`, `ConcurrentDatabaseReload` auf die Werte deiner Wahl setzen |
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

## Mehrere Drucker, Wartung, Archiv, Warteschlange

- **Mehrere Bambu-Drucker:** Unter *Einstellungen › Drucker* bekommt jeder Drucker eine Karte mit Modell (A1 mini, A1, A2L, P1P, P1S, P2S, X1C, X1E, X2D, H2S, H2D, H2C, H3C, P3C), IP, Seriennummer und Zugangscode. *+ Weiteren Drucker hinzufügen* legt einen neuen an.

  Jeder Drucker hat seine eigene Verbindung, eigene Aufträge, Pause-/Fehler-Meldungen (mit Druckername) und eigene Kosten (aufklappen: „Kosten dieses Druckers“). Live-Steuerung (Funktion, Standard aus): Pause, Fortsetzen, Abbrechen, Düse/Bett heizen auf der Drucker-Seite, jeweils mit Rückfrage.

  Bambu-Drucker melden ihre AMS selbst. Fehlende legt die App mit Typ und Fächern an („🧩 AMS erkannt“, abschaltbar unter *Funktionen*). Die Mehrfarb-Einheiten ordnest du unter *Einstellungen › Drucker & Mehrfarb-Einheiten* dem Drucker zu (Typ „AMS Lite“ für A1/A1 mini).

  Unter *Drucker* und *AMS/CFS* schaltest du oben zwischen den Druckern um; die Live-Grafik zeigt das passende Modell. Steckdosen ordnest du unter *Einstellungen › Strom & Steckdosen* je einem Drucker zu.
- **Bambu-Chips:** unbekannte Bambu-Rolle im AMS → im Zuordnen-Dialog „Ist neu: als neue Rolle anlegen“. Unter *Einstellungen › Drucker* kann das auch automatisch passieren.
- **Wartung** (*Mehr › Wartung & Reparaturen*): Aufgaben je Drucker nach Druckstunden, kg Filament, Anzahl Drucke und/oder Tagen, „💡 Vorschläge“ je Modell (Richtwerte, im Handbuch prüfen), ✓ Erledigt mit Notiz und Kosten (erscheinen bei den Kosten je Drucker), Protokoll.

  Wartungsartige Bambu-Meldungen (HMS: schmieren, verstopft, Riemen, Schneidmesser, Filter, Trockenmittel) machen die passende Aufgabe sofort fällig. Fällige Aufgaben kommen als Benachrichtigung.
- **Druckarchiv** (*Modelle › Druckarchiv*): jede gedruckte Datei wird beim Erfassen aufgehoben (Ordner `archive` im Datenverzeichnis). Je Modell: wie oft gedruckt, Erfolgsquote, Ø Gramm/Kosten/Zeit. „In den Druckordner“ legt die Datei in den Ordner `Drucke`, „Herunterladen“ lädt sie direkt in deinen Browser (auch eine reine Vorschau-Kopie, die sich nicht drucken lässt), „In die Warteschlange“ plant sie ein.
- **Warteschlange** (*Drucker › Warteschlange*): geplante Drucke mit „passt auf …“, also welcher Drucker die Farben gerade in der Mehrfarb-Einheit hat. Wird ein Drucker fertig und ein geplanter Druck passt, kommt eine Benachrichtigung.

  Gestartet wird wie gewohnt am Drucker oder im Slicer oder direkt mit **An … senden**: bei Klipper, OctoPrint und PrusaLink mit der Funktion `direct_send` (Standard aus, auf eigene Gefahr; lädt die geslicte Datei hoch und startet sie auf Wunsch, Bett frei bestätigen), bei Bambu Lab nur mit `bambu_send` zusammen mit der Live-Steuerung `live_control` (beide Standard aus; FTPS-Upload, Fächer nach Material und Farbe, bei zwei Düsen nur hochladen).

  Ohne diese Funktionen liest die App nur mit. Ein Drucker nimmt einen Auftrag nur an, wenn er frei ist. Planen geht aus dem Druckarchiv („In die Warteschlange“) oder im Projekt mit einer Datei aus der Netzwerkfreigabe.

  Startet ein Drucker eine Datei mit demselben Namen, steht dort „läuft gerade“; ist sie gut fertig, zählt die App die Anzahl herunter bzw. hakt den Eintrag ab.
- **Bestellvorschlag** (*Einkauf › 💡 Bestellvorschlag*): was fehlt (Mindestbestand, Reichweite unter 21 Tagen, änderbar im Feld „Vorlauf“ unter *Einstellungen › Einkauf & Bestellwesen*), schon abgezogen ist Lager, Zulauf und Einkaufszettel. Gruppiert nach dem Shop mit dem besten letzten Preis, je Sorte die bisherigen Shops mit Preis und Datum.
- **Filament-Chips:** *OpenPrintTag* (Prusa) liest das Handy direkt (NFC lesen, Chrome auf Android über HTTPS). Rolle anlegen oder zuordnen; unter *Rolle › NFC* lassen sich die Daten einer Rolle als OpenPrintTag schreiben (experimentell, gedacht für NFC-V-Chips). *TigerTag* speichert keine NDEF-Daten.

  Das liest nur ein Leser wie der ESP32 mit PN532: Seiten 4–39 als Hex an `POST /api/spooltag/raw` `{ "uid": "…", "hex": "…" }` schicken, Antwort enthält Hersteller, Material, Farbe, Gewicht und Rest. Die TigerTag-Listen (Hersteller/Material) lädt die App selbst von GitHub nach.

## Umziehen

So nimmst du deine Daten auf einen neuen Rechner mit.

1. In der alten App als Admin: *Einstellungen › Datensicherung & Export*, Abschnitt **Umziehen**, **📦 Umzugspaket herunterladen**. Ist die Verschlüsselung an, brauchst du beim Einspielen ihr Passwort oder den Wiederherstellungscode.
2. Installiere Layerholm auf dem neuen Rechner.
3. Öffne die neue App. Solange es noch kein Konto gibt, gib den Einrichtungscode ein, tippe auf **📦 Daten einspielen** und wähle das Paket. Gibt es schon ein Konto, spielst du es unter demselben Abschnitt mit **⬆ Umzugspaket einspielen** ein.

Im Paket stecken Datenbank, Konten, Einstellungen, Modelle, Druckarchiv, Warteschlange, Fotos, Belege, Wunschdateien und deine Grafiken. **Nicht dabei sind** eigene Etiketten-Clips, Zeitraffer und die Dateien im Druckordner. Kopier sie selbst. **Papierkorb und Änderungsprotokoll ziehen nicht mit um.** Hol in der alten App vorher zurück, was du aus dem Papierkorb noch brauchst. Das Paket enthält auch Zugangsdaten, bewahre es gut auf.

Hat die neue Installation schon Konten, bleiben Konten, Passwörter, API-Schlüssel, Rechnungen, Zahlungen, Mahnungen, Gäste der Pforte und Zugangsdaten aktuell. Skripte nutzen `GET /api/migration/export` und `POST /api/migration/import`, die alten Pfade `/api/umzug/export` und `/api/umzug/import` gelten weiter.

## Ohne Proxmox: Docker und NAS, Home Assistant, Windows, Raspberry Pi

Oben unter „Kurz: dein Weg“ stehen die Schritte. Hier folgen die Sonderfälle je Weg.

### Sonderfälle Windows

**Setup (empfohlen).** `Layerholm-Setup.exe` installiert nach `C:\Program Files\Layerholm` und bringt Node.js mit. Den Ordner kannst du im Setup ändern, ein Update schlägt den gewählten Ordner wieder vor. Das Setup richtet den Windows-Dienst „Layerholm“ ein.

**Wer darf Layerholm öffnen?** Auf der Setup-Seite **„Erreichbar“** wählst du:

- *Auf diesem PC und im Heimnetz* (wie bisher), oder
- *Nur auf diesem PC*. Dann kommt nur der Browser an diesem Rechner an Layerholm heran, und das Setup öffnet keine Regel in der Firewall (dem Türsteher, der Verbindungen von außen filtert).

Ein Update behält die Wahl. Später stellst du sie in der App um (*Einstellungen › Konto & Benutzer › Erreichbar*) und startest danach den Dienst neu. Wählst du im Setup bewusst neu, ersetzt das die Einstellung aus der App. Zurück ins Heimnetz geht unter Windows nur über das Setup, weil nur es die Firewall-Regel anlegt. Die Gast-Pforte bleibt in beiden Fällen im Heimnetz erreichbar.

Technisch ist die Wahl im Setup nur eine Vorgabe (die Umgebungsvariable `LAYERHOLM_BIND_DEFAULT=local`, also eine Einstellung, die dem Dienst beim Start mitgegeben wird). Die Einstellung in der App hat Vorrang, die Variable `HOST` sperrt beides.

**Stille Installation** (ohne Fenster, für Fortgeschrittene). Diese Angaben hängst du an den Aufruf an:

- `/LISTEN=local` oder `/LISTEN=network`: wer Layerholm öffnen darf.
- `/DATA="D:\Ordner"`: der Datenordner.
- `/ACCESS=library`, `locked` oder `open`: wer die Dateien lesen darf. `library` heißt: nur Administratoren, Bibliothek und Druckordner aber alle Benutzer. `locked` heißt: alles nur Administratoren. `open` heißt: alle Benutzer dürfen lesen.

**Daten.** Sie liegen unter `C:\ProgramData\Layerholm`, beim Setup änderbar.

**Update.** Führe die neue `Layerholm-Setup.exe` aus. Das Setup hält den Dienst an, legt die bisherige Fassung als `app.old` zur Seite, ersetzt das Programm und prüft den Start. Läuft die neue Fassung nicht, kommt die bisherige zurück ([Zurück zur vorigen Fassung – Windows](#zurück-zur-vorigen-fassung--windows)). Die Daten bleiben.

**Deinstallieren.** *Einstellungen › Apps › Installierte Apps › Layerholm › Deinstallieren*. Das entfernt Dienste, Firewall-Regeln, Programmordner und Einträge im Startmenü. Die Daten bleiben liegen: der Datenordner (`C:\ProgramData\Layerholm`) und, falls du die Gast-Pforte eingerichtet hattest, `C:\ProgramData\Layerholm-Gateway` mit den Daten deiner Gäste.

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

**Zugang:** Ist das Paket privat, brauchst du `docker login ghcr.io` mit einem Token (einem Ersatzpasswort von GitHub), das `read:packages` erlaubt. **Ungeprüft:** Das Laden des fertigen Abbilds aus ghcr.io.

**Lizenzen im Abbild.** Die Liste aller enthaltenen Pakete mit Version, Lizenz und Quelltext-Angebot liegt im Abbild unter `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`.

**Beispiel mit HTTPS (verschlüsselte Verbindung).** `docker-compose.https.yml` ergänzt die Compose-Datei um den Webserver Caddy: `docker compose -f docker-compose.yml -f docker-compose.https.yml up -d`. Dafür brauchst du eine Kopie von `Caddyfile.example` mit dem Namen `Caddyfile`.

Caddy bekommt in einem eigenen Netz (172.28.0.0/24) die feste Adresse 172.28.0.2. Diese Adresse trägst du in Layerholm unter *Zugriff von außen* als Reverse-Proxy ein. Die Datei sagt, wie du Netz und Adresse änderst. Das Beispiel ist fürs Heimnetz und fürs VPN. Das Beispiel lässt Port 3000 offen, denn Compose hängt Portlisten an.

**Vorlage für Unraid.** `unraid-template.xml` (Docker › Container hinzufügen): Abbild `ghcr.io/layerholm/layerholm:latest`, Port 3000, Datenordner `/mnt/user/appdata/layerholm` auf `/data`, `TZ`, `PUID` 99, `PGID` 100.

Die Selbstprüfung steht schon im Dockerfile (`/health` alle 60 Sekunden), `docker compose up -d --wait` wartet darauf. **Ungeprüft:** Beide Beispiele liefen noch nicht auf einem echten Docker-Gerät oder Unraid. Tests prüfen nur ihren Aufbau und dass sie zu `docker-compose.yml` passen.

**Achtung bei Zugriff von außen:** Gib Port 3000 des Containers **nie direkt ins Internet frei** (keine Portweiterleitung am Router auf diesen Port).

Hinter dem Portvermittler von Docker (docker-proxy, Docker Desktop, teils auch das NAS) kommen alle Verbindungen von der Adresse von Docker (zum Beispiel `172.17.0.1`), sie sehen also aus wie aus dem Heimnetz. Layerholm erkennt dann nicht, was von außen kommt, und die Sperre für Zugriffe von außen und die Pflicht zum zweiten Anmeldecode (Zwei-Faktor) greifen nicht.

Unter Docker und im Home-Assistant-Add-on kommst du von außen deshalb nur per VPN (eine verschlüsselte Verbindung in dein Heimnetz) an die App. Gib am Router keinen Port auf die App frei, auch nicht über einen Reverse-Proxy. Gäste kommen über die Gast-Pforte. Diese Warnung steht auch in `docker-compose.yml`.

**Vertrauenswürdige Proxys.** Unter *Einstellungen › Konto & Benutzer › Zugriff von außen* trägst du im Feld „Reverse-Proxy auf einem anderen Gerät“ die Adressen ein. Es gelten nur Heimnetz-Adressen, höchstens 10, und ändern kannst du sie nur aus dem Heimnetz. Ein Proxy auf demselben Rechner gilt immer. Skripte nutzen dafür `PUT /api/auth/external` mit `{proxies}`.

Von einem eingetragenen Proxy zählt nur die letzte Adresse, die er als Absender mitschickt (`X-Forwarded-For`). Ohne Eintrag hält die App alles hinter einem fremden Proxy für Heimnetz, und die Sperren für draußen greifen nicht. Die Seite zeigt dir die Adresse, von der sie gerade aufgerufen wurde.

**Container erkennen.** Das Docker-Abbild setzt `LAYERHOLM_CONTAINER` auf `1`. Dann sperrt die App die Einstellung „Erreichbar“: Docker, Podman und das Home-Assistant-Add-on bleiben im Heimnetz, weil der Port von außen auf den Container zeigt. `0` schaltet die Erkennung aus. Ohne die Variable erkennt die App Container selbst.

### Sonderfälle Home Assistant

Das Add-on liegt in `homeassistant/layerholm/`. Die Daten liegen im Speicher des Add-ons (`/data`), die Druckdateien in `/share/layerholm`.

Die Seitenleiste von Home Assistant (Ingress) geht nicht, das Add-on hat einen eigenen Port 3000. Mit der Option `https` kommt zusätzlich HTTPS auf Port 8443 fürs Heimnetz dazu (Zertifikat aus `/ssl`). Von unterwegs erreichst du die App nur per VPN, gib am Router weder 3000 noch 8443 frei.

**Über die Repo-Adresse** (`https://github.com/layerholm/layerholm`) holt Home Assistant das fertige Abbild `ghcr.io/layerholm/layerholm` und baut nichts. Dieser Weg ist noch nicht geprüft. **Aus dem Paket** `layerholm-ha-addon.tar.gz` baut Home Assistant das Add-on auf dem Gerät. Wie du beides einrichtest und aktualisierst, steht in `DOCS.md` des Add-ons.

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

## Gast-Pforte (optional, ab Werk aus)

Die Gast-Pforte ist ein zweites, kleines Programm (`gateway/`, eigene Datenbank `gateway.db`, Port 3100 für Gäste, Port 3101 nur für die App). Gäste melden sich dort mit Einladungslink und Konto an, stellen Druckwünsche und schreiben Nachrichten, ohne je an die App zu kommen.

Die Pforte ist der einzige Weg für Gäste: Die Benutzerverwaltung der App kennt nur Admin, Werkstatt und Nur ansehen, und einen Gast-Zugang direkt an der App gibt es nicht. Die Pforte darf auch nur intern laufen, zum Beispiel für Familie und Freunde im Heimnetz. Unter Docker und im Home-Assistant-Add-on geht das so nicht: Dort erkennt die Pforte das Heimnetz nicht (siehe „Innen und außen unter Docker“).

**Docker:** Auch Gäste im eigenen WLAN brauchen HTTPS, und du schaltest *Zugang von außen* ein. **Home-Assistant-Add-on:** Du brauchst einen HTTPS-Proxy, trägst seine Adresse bei der Option `guest_proxy` ein und schaltest *Zugang von außen* ein (Schritte in der Dokumentation des Add-ons).

Zugriff von außen ist eine eigene Entscheidung und braucht HTTPS (siehe unten). Du stellst sie in der App unter *Mehr › Gäste › Zugang von außen* ein: aus (Vorgabe), an mit Zwei-Faktor (6-stelliger Code aus einer Authenticator-App, empfohlen) oder an mit sicherem Passwort. Weniger Schutz bestätigst du ausdrücklich.

Hast du nie etwas gewählt, ändert die App nichts an der Pforte. Die App fragt die Pforte alle 20 Sekunden ab. Die Pforte ruft die App nie an.

**Kurz einrichten:**

1. Schalte die Pforte am Server ein. Such dir deinen Weg:

   | Du hast | So geht’s |
   | --- | --- |
   | **Linux, Proxmox**, neu installiert | `WITH_GATEWAY=1 bash layerholm/install.sh` (Proxmox: `WITH_GATEWAY=1 bash proxmox-install.sh`) |
   | **Linux, Proxmox**, schon installiert | in der Datei `/var/lib/layerholm-gateway/gateway.env` `GATEWAY_ENABLED=0` auf `1` stellen, dann `systemctl enable --now layerholm-gateway`. In einem Befehl: `sed -i 's/^GATEWAY_ENABLED=0/GATEWAY_ENABLED=1/' /var/lib/layerholm-gateway/gateway.env && systemctl enable --now layerholm-gateway` |
   | **Windows** | Setup ausführen und den Haken *Gast-Pforte einrichten* setzen |
   | **Docker** | in `docker-compose.yml` vor `GATEWAY_ENABLED: "1"` und vor `"3100:3100"` das `#` löschen, dann `docker compose up -d` |
   | **Home Assistant** | im Add-on die Option `guest_gateway` einschalten |

2. Schalte in der App unter *Einstellungen › Funktionen* die Funktion *Gast-Pforte* ein.
3. Nur Docker und Add-on: Richte HTTPS ein (Docker: [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md), Add-on: Option `guest_proxy`) und schalte unter *Mehr › Gäste* den *Zugang von außen* ein. Sonst kommt kein Gast herein.
4. Lade unter *Mehr › Gäste* deinen ersten Gast ein.

Zugriff aus dem Internet ist ein eigener Schritt, siehe [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md). Alles Weitere in diesem Kapitel sind Sonderfälle und Einzelheiten für Betreiber. Zwei Wörter darin: **clamd** ist der Virenscanner als Dienst, ein **Proxy** ein Programm, das Anfragen weiterreicht.

**Stand.** Gebaut und mit Attrappen, Testprozessen geprüft: Einladung, Konto, Anmeldung (optional mit Zwei-Faktor-Code), Wünsche, Nachrichten, Dateien, Abholung mit Termin und Foto, Fragenkatalog, Sicherung und Neuaufbau, Auskunft und Löschen über beide Teile.

Auf echten Systemen geprüft: der Windows-Dienst auf Windows 11 (Neuinstallation, Update, Rückweg, Deinstallation), `install.sh` samt Update und Rückweg auf Debian 12 und der Betrieb in Docker auf Debian 12 (Release-Paket und Klon, Update, Rückweg).

Aus dem Internet lief die Pforte beim Autor mit echten Gästen: FRITZ!Box-Freigabe, Caddy, HTTPS, Handy im Mobilfunk. **Ungeprüft:** Fotos und Dateien von echten Gästen, andere Proxys und ein echter Virenscan mit Testvirus unter Windows und Docker. Probiere die Pforte mit eigenen Testgästen aus, bevor du echte einlädst.

**Adresse für Gäste.** Die Anmeldeseite der Pforte liegt unter `/guest`. Neue Einladungen nennen diese Adresse. Alte Links und Lesezeichen mit `/gast` funktionieren weiter.

### Einrichten: Einzelheiten für Betreiber

Die Pforte steckt in jedem Paket unter `gateway/` und bleibt ab Werk aus. Sie startet nur mit `GATEWAY_ENABLED=1`. In der App schaltest du die Funktion *Gast-Pforte* ein (*Einstellungen › Funktionen*). Die Umgebung der App braucht `GATEWAY_URL` (meist `http://127.0.0.1:3101`) und `GATEWAY_KEY_FILE` (Pfad zu `sync-key.json`). Die Installer tragen beides ein.

- **Linux und Proxmox:** `install.sh` legt den Benutzer `layerholm-gateway`, den Ordner `/var/lib/layerholm-gateway` (Rechte 750), den Dienst `layerholm-gateway` und den Schlüssel an. `gateway.env` schreibt das Skript nur beim ersten Mal.

  Einschalten: `WITH_GATEWAY=1 bash install.sh` bei der Erstinstallation, später `GATEWAY_ENABLED=1` in `/var/lib/layerholm-gateway/gateway.env` (die Zeile steht dort als `GATEWAY_ENABLED=0`) und `systemctl enable --now layerholm-gateway`, dann der Schalter in der Oberfläche.

  Danach verbindet sich die App innerhalb weniger Sekunden mit der Pforte. `NO_GATEWAY=1` lässt die Pforte weg. Mit dem Dienst der Pforte startet auch `clamav-freshclam` und lädt die Virensignaturen (rund 300 MB).
- **Update unter Linux:** `install.sh` hält App und Pforte an, tauscht beide, startet erst die Pforte, dann die App. Startet die neue Pforte nicht, rollt das Skript App und Pforte gemeinsam auf die vorige Fassung zurück und endet mit Rückgabewert 1. Im Ordner `/opt/layerholm.failed` liegt die verworfene Fassung zur Fehlersuche.

  Hat die neue Pforte ihre Datenbank schon auf ein neueres Schema gehoben, startet die vorige Pforte danach nicht. Die Meldung nennt dann den Weg: `gateway.db` beiseitelegen, Pforte starten, in der App *Pforte neu aufbauen*. Dasselbe gilt für `install.sh --rollback`, das die Pforte jetzt mitprüft und ihre Dienstdatei zurücklegt.
- **Gehärteter App-Dienst (Linux, D6).** `install.sh` schreibt den Dienst `layerholm` mit Schutzschaltern von systemd (dem Teil von Linux, der Dienste startet): `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectKernelLogs`, `RestrictSUIDSGID` und `LockPersonality`.

  Schreiben darf der Dienst nur im Datenordner (dort liegt auch der Druckordner mit der Samba-Freigabe) in Ordnern, die du in `/etc/default/layerholm` über `PRINTFILES_DIR` oder `LIBRARY_DIR` umgelegt hast, und unter `/mnt` und `/media` (eingehängte Laufwerke und NAS-Freigaben für Sicherungs- und Belegordner).

  Ein Ziel, das du in der Oberfläche wählst und das woanders liegt, kannst du nicht schreiben: Du bekommst die Meldung „Der Ordner ist für den Dienst schreibgeschützt“. Trag den Ordner dann mit `systemctl edit layerholm` unter `ReadWritePaths` ein und starte den Dienst neu.

  Absichtlich offen bleiben USB, Geräte, Netz und Fähigkeiten: Drucker im LAN, Kamera, USB-Scanner, mDNS und Samba laufen wie vorher. Legst du einen Ordner mit Leerzeichen im Namen an, trägst du ihn selbst unter `ReadWritePaths` ein (`systemctl edit layerholm`).

  Startet die App nach einem Update wegen der Härtung nicht, rollt `install.sh` zurück und legt auch die alte Dienstdatei wieder hin. Prüfen: `systemd-analyze security layerholm`. Der Dienst läuft so auf Debian 12 im Proxmox-Container. Die Ausgabe von `systemd-analyze security` hat noch niemand ausgewertet.
- **Sofortscan (clamd, Linux):** `WITH_CLAMD=1 bash install.sh` installiert `clamav-daemon`. Rechne mit etwa 1 GB Arbeitsspeicher im Ruhezustand. Beim Nachladen der Signaturen steigt der Bedarf kurz auf bis zu 2 GB, weil clamd alte und neue Datenbank zugleich hält.

  Hat das Gerät weniger als rund 3,5 GB, setzt `install.sh` `ConcurrentDatabaseReload no`: clamd lädt dann nacheinander nach und scannt dabei kurz nicht. Ein Proxmox-Container mit 2 GB Arbeitsspeicher reicht für App und Pforte (zusammen rund 170 MB).

  `proxmox-install.sh` fragt nach clamd: mit „ja“ legt es den Container mit 3072 MB Arbeitsspeicher und 1024 MB Swap an, sonst mit 2048 MB und 512 MB (nicht auf einem echten Proxmox geprüft). Ohne clamd läuft die Pforte weiter, die App prüft jede Datei trotzdem selbst.

  Ist `GATEWAY_CLAMD` eingetragen, ist `GATEWAY_CLAMD_STRICT` ab Werk an: Die Pforte lehnt dann mit einem klaren Text jede Datei ab, die clamd nicht prüfen kann, weil sie über der Grenze von clamd liegt (`StreamMaxLength`, `install.sh` hebt sie auf mindestens 60 MB) oder weil clamd nicht antwortet.

  Die Gäste müssen es später noch einmal versuchen, und es geht keine Datei ungeprüft durch. `GATEWAY_CLAMD_STRICT=0` schaltet die Strenge aus. Ob der Sofortscan an ist, steht am Ende von `install.sh` (*Sofortscan der Pforte: an/aus*) und im Selbsttest der Pforte als Wert `clamd` (aus, an, streng).
- **Docker und Home-Assistant-Add-on:** Die Pforte läuft als zweiter Prozess im selben Container, unter dem Benutzer `gateway` (vorher `pforte`, gleiche Nummer 10100), in `/data/gateway` (Rechte 700, früher `/data/pforte`; der Entrypoint benennt ihn beim Start um).

  Docker schaltest du mit `GATEWAY_ENABLED=1` ein, das Add-on mit der Option `guest_gateway` (vorher `gast_pforte`). Den Port 3100 gibst du in `docker-compose.yml` bzw. im Netzwerk-Reiter des Add-ons frei. Ein zweiter Container nur für die Pforte (`GATEWAY_ONLY=1`) steht als auskommentiertes Beispiel in `docker-compose.yml`.

  **Docker und das Add-on starten kein clamd.** Die Pforte scannt dort nie sofort, nur die App prüft jede Datei danach.

  Der Druckeingang (Drucke, Warteschlange und Bibliothek unter `share/layerholm` bzw. `/data/printfiles`, früher `/data/druckdateien`) ist ab Werk für alle beschreibbar (Modus 777), damit Samba und der HA-Share hineinschreiben können.

  Dann kann auch der Pforten-Prozess dort schreiben, und beim Start steht eine Warnung im Protokoll. Willst du das sperren, setzt du unter Docker `PRINTFILES_PRIVATE=1` und im Add-on die Option `printfiles_private` („Druckordner privat“, früher `druckordner_privat`, ab Werk aus).

  Der Eingang wird dann 770: Nur die App schreibt dort, Samba und der HA-Share kommen nicht mehr hinein. Die Einstellung sperrt alle drei Ordner, auch wenn die Pforte aus ist.
- **Innen und außen unter Docker (D4).** Hinter dem Portvermittler von Docker kommen alle Verbindungen scheinbar von einer Adresse im Docker-Netz. Die Pforte kann dort nicht unterscheiden, ob ein Gast im Heimnetz sitzt oder aus dem Internet kommt.

  Darum zählt unter Docker und im Add-on jeder Gast ab Werk als **außen**: HTTPS-Pflicht und die strengeren Regeln für Gäste von außen gelten für alle.

  Als **innen** zählen nur Netze, die du in `GATEWAY_INNER_NETWORKS` einträgst: Adressen oder Netze mit Präfix, durch Komma getrennt, zum Beispiel `192.168.178.0/24` (siehe `docker-compose.yml`). Das nützt nur, wenn Gäste die Pforte mit ihrer echten Adresse erreichen, etwa mit `network_mode: host`.

  Das Add-on bietet dafür keine Option.

  Solange du kein Netz einträgst, kommt unter Docker mit den Vorgaben kein Gast herein. Auch Gäste im eigenen WLAN brauchen HTTPS, also einen Proxy vor Port 3100 samt `GATEWAY_PROXY=1` ([`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md)), und du schaltest in der App *Mehr › Gäste › Zugang von außen* ein. Die Gäste-Seite sagt das auch.

  Im Add-on trägst du den Proxy bei der Option `guest_proxy` ein, mit einzelnen Adressen. Netze als innen lassen sich dort nicht eintragen. Unter Linux/Proxmox und Windows ändert sich nichts, solange die Variable leer ist: Dort sieht die Pforte die echte Quelladresse, und eine private Adresse zählt als innen.

  Trägst du dort Netze ein, zählen nur noch diese als innen.
- **Home Assistant, Ausfall:** Stürzt die App ab, beendet der Container auch die Pforte. Der Supervisor startet das Add-on nur neu, wenn du auf der Add-on-Seite den Schalter *Watchdog* einschaltest. Tu das als Erstes.
- **Windows:** Im Setup wählst du die Aufgabe *Gast-Pforte einrichten*.

  Sie legt den Dienst `LayerholmGateway` mit dem virtuellen Konto `NT SERVICE\LayerholmGateway`, den Ordner `C:\ProgramData\Layerholm-Gateway` (bis 15.12.2026 `Layerholm-Pforte`; ein Update benennt ihn um, der Rückweg benennt ihn zurück; nur Administratoren, SYSTEM und das Dienstkonto) und eine Firewall-Regel für Port 3100 im privaten Netz an.

  Der Datenordner der App verbietet dem Dienstkonto jeden Zugriff. Unter Windows gibt es keinen Sofortscan. Auf Windows 11 geprüft: Neuinstallation mit Pforte, Einladung, Gast-Anmeldung, Druckwunsch, Update, Rückweg und Deinstallation. Ungeprüft bleiben der Zugang von außen und echte Handys.
- **Trennung prüfen:** Layerholm prüft, ob die Pforte die Daten der App lesen kann (Linux, Proxmox und Raspberry Pi bei jeder Installation und jedem Update, Docker und Add-on bei jedem Start), auch die Kopie für die Home-Assistant-Sicherung (`ha-backup.db`). Das Ergebnis steht unter *Gäste*.

  Bei `lesbar` zeigt die App eine Warnung. Bei `unbekannt` (Windows, Pforte im eigenen Container oder Prüfung als root) stelle selbst sicher, dass die Pforte die Daten der App nicht lesen kann. Der Selbsttest der Pforte meldet der App außerdem den Stand des Sofortscans (`clamd`: aus, an oder streng).
- **HTTPS:** `gateway/gateway-https.sh <Domain>` richtet auf Linux Caddy vor Port 3100 ein. Gib im Router nur 443 frei, nie 3100 oder 3101. Die Anleitung mit Proxy-Protokollen, DynDNS und Zertifikatsprotokollen: [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md).
- **Sicherheit:** Die Pforte lehnt Anfragen von außen ohne HTTPS selbst ab (403). Sie sendet `Strict-Transport-Security` (sagt dem Browser: nur noch verschlüsselt) und setzt das Sitzungs-Cookie mit dem Präfix `__Host-` nur, wenn die Verbindung HTTPS ist: direkt oder über einen vertrauenswürdigen Proxy, der `X-Forwarded-Proto: https` meldet.

  Ein API-Schlüssel der App kann Gästen der Pforte keine Nachrichten schicken und keine Wünsche von Gästen löschen (403); Lesen geht, ohne Namen.

  Hinter einem Proxy auf einem anderen Gerät trägst du dessen Adresse in `GATEWAY_PROXY_ADDRESSES` ein, sonst bekommen alle Gäste von außen 403. Der Dienst `layerholm` der App ist unter Linux gehärtet (siehe Punkt „Gehärteter App-Dienst“).

  Weitere Variablen: [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

### Gäste einladen

Gäste lädst du nur über die Pforte ein.

Ohne verbundene Pforte steht nirgends *Gast einladen*; die Seite *Gäste* erklärt dann je Installationsart, wie du die Pforte einschaltest (Linux: `GATEWAY_ENABLED=1` in `gateway.env` und `systemctl enable --now layerholm-gateway`, Windows: Setup-Aufgabe *Gast-Pforte einrichten*, Docker: `GATEWAY_ENABLED=1`, Home-Assistant-Add-on: Option `guest_gateway` (vorher `gast_pforte`)) und dass sie auch nur intern laufen darf.

Der Einrichtungs-Assistent fragt bei der Nutzungsart nur, ob Gäste nur im Heimnetz oder auch von außen (über einen HTTPS-Proxy) kommen sollen. Unter Docker und im Add-on sagt er dazu, dass die Pforte das Heimnetz nicht erkennt. Ist die Pforte aktiv, führt der Einladungsweg über die Seite *Gäste* (*Mehr › Gäste*, nur für Admins, mit eingeschalteter Funktion). Oben steht *Gast einladen*.

Du gibst einen Namen an, wählst die Gültigkeit des Links (1, 3, 7, 14 oder 30 Tage) und ob das Konto nach einer Frist abläuft oder dauerhaft bleibt. Die Kontodauer zählt ab dem Einlösen des Links, nicht ab der Einladung: Ein Konto läuft frühestens ab dem Einlösen ab, auch wenn der Gast den Link erst am letzten Tag benutzt.

Eine Frist von n Tagen sind n mal 24 Stunden: Über die Zeitumstellung endet das Konto eine Stunde früher oder später als die Uhr an der Wand, und das angezeigte Datum kann um einen Tag danebenliegen. Die App zeigt den vollen Link einmal an. Du kopierst ihn, teilst ihn oder schickst ihn über WhatsApp.

Fehlt die Adresse, unter der Gäste die Pforte erreichen (zum Beispiel `https://gast.example.de`, ohne Pfad), fragt die App sie an dieser Stelle ab, statt einen halben Link zu zeigen.

Die Seite hat drei Reiter: *Gäste*, *Fristen und Löschungen* und (mit dem Katalog-Editor) *Materialberatung*. Die Liste zeigt jeden Gast mit Zustand (eingeladen, aktiv, gesperrt, Löschung ausstehend, abgelaufen) und den Knöpfen Sperren, Freigeben, Verlängern, Dauerhaft oder *Auf 30 Tage befristen* und Löschen.

Sperren und Löschen gehen auch, wenn die Pforte gerade nicht antwortet: Die App merkt beides vor, zeigt es in der Liste und holt es nach. Bis dahin kann sich der Gast in der Pforte noch anmelden. Eine vorgemerkte Sperre nimmst du mit *Freigeben* zurück, solange die App sie noch nicht zu senden versucht hat.

Alles andere (Verlängern, Freigeben, Dauerhaft, Befristen, neuer Link, Zugang zurücksetzen) geht nur, solange die Pforte antwortet.

### Pforte neu aufbauen und Schlüssel erneuern

- **Pforte neu aufbauen:** Reiter *Fristen und Löschungen*. Nach dem Zurückspielen einer Sicherung (auch beim Umzug) oder wenn die Pforte neu aufgesetzt wurde oder ihre Daten auf einem älteren Stand sind, baut die App sie aus ihren eigenen Daten neu auf, von selbst (abschaltbar) oder mit *Pforte neu aufbauen*.

  Die App legt fehlende Konten an, schickt Wünsche, Verlauf, Abholung, Termin und Foto zurück und beachtet die Löschliste. Gelöschte Gäste kommen nie zurück. Ein Konto, das die Pforte noch hat, bleibt unverändert, ihr neueres Passwort gewinnt.

  Gäste, die ihr Konto nie geändert haben und deren Kapsel fehlt, brauchen nach einem Totalverlust eine neue Einladung. Die Datenbank der Pforte ist von den Sicherungen ausgenommen (im Add-on per `backup_exclude`).
- **Schlüssel der Pforte erneuern** (zum Beispiel nach einem Verdacht, dass er abgeflossen ist). Einen Knopf dafür gibt es noch nicht. Von Hand, als root:
  1. `systemctl stop layerholm-gateway layerholm`
  2. `rm /var/lib/layerholm-gateway/sync-key.json`
  3. `runuser -u layerholm-gateway -- env GATEWAY_DATA_DIR=/var/lib/layerholm-gateway node /opt/layerholm/gateway/server.js --create-key`
  4. `install -m 600 -o layerholm -g layerholm /var/lib/layerholm-gateway/sync-key.json /var/lib/layerholm/gateway-key.json`
  5. `systemctl start layerholm-gateway layerholm`

  Unter Docker und im Add-on löschst du `sync-key.json` im Ordner `gateway` des Datenordners (bei einer eingehängten alten Installation heißt er noch `pforte`), startest den Container neu und der Entrypoint legt Schlüssel und Kopie neu an. Die erste Abfrage nach dem Tausch holt alles nach, es geht nichts verloren. `--create-key` überschreibt nie einen vorhandenen Schlüssel.

### Wünsche, Nachrichten, Dateien, Abholung

- **Wünsche:** Ein Gast stellt in vier Schritten einen Wunsch (mit Fragen zu Einsatz und Material und einem Vorschlag), schreibt Nachrichten und sieht den Stand samt „Teile gedruckt: n von m“. Die App holt den Wunsch ab und legt ihn unter *Wünsche* als Wunsch dieses Gasts an.

  Fragst du zurück, nimmst du an oder druckst du, sieht der Gast den neuen Stand. Ändert der Gast Felder, bevor du annimmst, kommen die Änderungen an. Neue Wünsche aus der Pforte stehen in der App immer auf *neu*: Den Stand bestimmt die Werkstatt, nie die Pforte. Hast du einen Wunsch schon angenommen, gilt die Fassung der App.

  Kommt danach noch eine Änderung des Gasts, übernimmt die App sie nicht, der Gast sieht weiter die Fassung der App und bekommt eine Nachricht dazu, und du siehst am Wunsch einen Hinweis. Löschst du einen Wunsch, löscht die App ihn auch in der Pforte.

  Material und Farbe zur Auswahl liest die App aus deinem Lager (ohne leere Rollen, Muster und Mengen). Aktualisiere Pforte und App am besten zusammen.
- **Fotos der Gäste (ab Werk aus):** Gäste hängen Fotos an Wunsch und Nachrichten (JPEG, PNG, WebP). Du schaltest sie in der App unter *Einstellungen › Funktionen* ein. Die Pforte entfernt Standort und Kameradaten und prüft jedes Foto mit clamd (`GATEWAY_CLAMD`); ohne erreichbaren Scanner nimmt sie nichts an, außer du setzt `GATEWAY_IMAGE_SCAN=0`. Grenzen: `GATEWAY_IMAGE_MAX_MB` (6) und `GATEWAY_IMAGES_PER_WISH` (6).
- **Dateien (ab Werk aus):** Gäste hängen an einen Wunsch eine 3MF- oder STL-Datei (Vorgabe höchstens 50 MB je Datei über `GATEWAY_FILE_MAX_MB`, 3 Dateien und 150 MB je Tag). Mit Sofortscan im strengen Modus gilt die kleinere der beiden Grenzen: Der Scan prüft höchstens `GATEWAY_CLAMD_MAX_MB` (ab Werk 25).

  Für bis zu 50 MB setzt du `GATEWAY_CLAMD_MAX_MB=50`; `install.sh` hebt `StreamMaxLength` und `MaxFileSize` dafür auf 60M und setzt `AlertExceedsMax yes`, damit ein zu großes Archiv als Fund gilt statt als sauber.

  Lädt clamd gerade Signaturen nach (auf Geräten unter etwa 3,5 GB sperrt das rund 40 Sekunden), wartet ein Upload bis zu zwei Minuten, danach meldet die Pforte „Die Virenprüfung ist gerade nicht möglich. Versuche es später noch einmal.“.

  Zum Einschalten setzt du `GATEWAY_FILES=1` und schaltest die Funktion *Gast-Pforte: Modelle der Gäste* ein. Mit `GATEWAY_CLAMD` scannt die Pforte sofort, die App prüft danach jede Datei noch einmal. Der Gast sieht „wird geprüft“, „geprüft“ oder „abgelehnt“.

  Ein Upload ohne Absenden verschwindet nach 24 Stunden, eine nicht abgeholte Datei nach 7 Tagen. Ist die Platte der Pforte voll, antwortet sie mit 507 und dem Hinweis, dass kein Platz da ist.
- **Abholung, Termin, Foto (ab Werk aus):** *Gast-Pforte: Abholung* einschalten. Bei einem gedruckten Wunsch erscheint *Abholung* mit dem Haken „abholbereit“, einem Hinweis (bis 200 Zeichen), einem Terminvorschlag und dem Foto vom fertigen Druck.

  Der Gast sieht den Hinweis und den Tag, schlägt selbst einen Termin vor oder sagt deinem Vorschlag zu. Das Foto sieht nur der Gast, dem der Wunsch gehört. Die Pforte schreibt das Bild neu und entfernt Ortsangaben. Erlaubt sind JPEG und PNG.
- **Fragenkatalog (ab Werk aus):** *Gast-Pforte: Katalog-Editor* einschalten. Im Reiter *Materialberatung* bearbeitest du Fragen und Gewichtung und probierst sie in der Vorschau aus. Jedes Speichern erhöht die Version, ein Wunsch behält die Version, mit der er entstand. *Vorgabe wiederherstellen* holt den Ausgangskatalog zurück.
- **Protokollversion:** Pforte und App verstehen die neueste Protokollversion und die zwei davor. So klappt ein Update auch in zwei Schritten. Passen die Versionen nicht, holt die App nichts ab und zeigt „Pforte und App haben unterschiedliche Versionen. Beide aktualisieren“.

  Läuft die Pforte in einem eigenen Container, aktualisiere beide zusammen und starte beide neu, ohne den Fehlerzähler zu erhöhen. Welche Nummer gerade gilt, steht in `layerholm/shared/protocol.js`, nicht in dieser Anleitung.

### Ausfall und Alarm

Antwortet die Pforte länger als 10 Minuten nicht, schickt die App eine Meldung (Meldungsart *Gast-Pforte seit über 10 Minuten nicht erreichbar (und wieder erreichbar)*, unter *Einstellungen › Benachrichtigungen* einzeln abschaltbar, Vorgabe an) und schreibt einen Eintrag ins Ereignisprotokoll.

Kommt die Pforte zurück, folgt eine Entwarnung. Die Meldung nennt keine Namen. Gäste merken den Ausfall sofort, du sonst erst auf der Seite *Gäste*.

### Fristen und Löschen

- **Fristen** (Reiter *Fristen und Löschungen*; die Pforte rechnet Fristen und Termine in der Zeitzone der App (Einstellungen › Zeitzone, ab Werk Europe/Berlin); die App sendet sie mit den Einstellungen, fehlt sie, gilt Europe/Berlin): Abgelaufene Pforten-Konten und unbenutzte Einladungen löscht die Pforte 30 Tage nach Ablauf, IP-Einträge nach 7 Tagen, abgeschlossene Wünsche samt Nachrichten 30 Tage nach Abschluss.

  Die Fristen sind einstellbar (`gateway_delete_days` 1 bis 3650, `gateway_ip_days`). Die App sendet sie nach jeder Änderung und nach jedem Neuaufbau.
- **Gäste verwalten.** Sperren, Entsperren, Verlängern, Dauerhaft und Löschen gibt es nur auf der Seite *Gäste*; *Konto & Benutzer* zeigt Gäste nicht. Ist die Pforte nicht erreichbar, zeigt die Seite nur *Sperren*, *Freigeben* für eine noch nicht gesendete Sperre und *Löschen*.

  Rolle, Passwort und Zwei-Faktor eines Gasts ändert nur die Pforte. Ein Gast, der gerade erst eingelöst hat, lässt sich bis zum nächsten Abholen (bis 20 Sekunden) noch nicht sperren; die App sagt dann, du sollst es gleich noch einmal versuchen.
- **Gäste sind auch Kunden.** Ab Werk ist die Pforte für Freunde gedacht. Unter *Einstellungen › Drucken für andere* schaltest du *Gäste sind auch Kunden (geschäftlich)* ein, dann trägst du Impressum und Datenschutzerklärung ein (Beispieltexte mit Platzhaltern, keine Rechtsberatung, lass sie prüfen).

  Die Pforte zeigt sie unter `/imprint` und `/privacy-statement` mit Links unter der Anmeldung. Wer die Pforte betreibt, ist selbst verantwortlich ([docs/legal/DISCLAIMER.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md)).
- **Fristen.** Ein Konto in der Pforte gilt für die gewählte Dauer ab dem Einlösen, die Pforte löscht es 30 Tage nach Ablauf (Einstellung Löschfrist der Pforte). Beim Update entfernt die App alte App-Gäste aus früheren Fassungen. Ihre Wünsche löscht die App dabei, auch die angenommenen. Die Meldung an den Admin und das Löschprotokoll nennen beide Zahlen.
- **Zurückspielen und Pforte.** Ein Zurückspielen lässt Liste der Pforten-Gäste, Warteschlangen und Löschprotokoll unangetastet. Der Neuaufbau trägt Gäste, die in der Liste fehlen, aus den Kapseln (den gespeicherten Paketen der Gäste) nach.
- **Die Pforte darf nie mehr erlauben als die App.** Kommt der Datenordner der Pforte auf einen älteren Stand zurück (Sicherung, Snapshot, Kopie), vergleicht die App ihn mit ihrer Liste: nach ihrem Start, nach einer Unterbrechung, bei einer neuen Datenbank, beim Neuaufbau und sonst alle fünf Minuten. Sie sperrt, befristet und löscht in der Pforte, was bei ihr schon so ist, schließt alte Einladungs- und Reset-Links und stellt den Zugang von außen wieder so streng ein wie gewählt. Jeder Eingriff steht mit der Nummer des Kontos im Ereignisprotokoll. Lockerer macht die App nichts, und Konten, die sie nicht kennt, lässt sie in Ruhe. Eine Pforte älterer Fassung zeigt nur ihre Konten, dort bleiben Links und Zugang unverglichen.

  Nicht zurückholen kann die App, was nur in der Pforte stand: Hat ein Gast sein Passwort oder seinen zweiten Faktor geändert, gilt nach dem Zurückspielen wieder das alte, und eine dadurch beendete Sitzung lebt bis zu ihrem Ablauf weiter. Geht es um ein Passwort, das jemand kennt, sperre den Gast oder setze seinen Zugang zurück.
- **Neuaufbau und Selbstlöschung (bekannte Lücke).** Löscht ein Gast sein Konto, und die Pforten-Datenbank geht verloren, bevor die App das Ereignis abgeholt hat, taucht das Konto beim Neuaufbau wieder auf, weil das Ereignis nur in der verlorenen Datenbank stand. Das Fenster ist klein. Der Gast löscht dann erneut; die Löschliste hält das Konto in der App weg.
- **Docker.** Hinter dem Portproxy von Docker sieht die Pforte alle Gäste mit derselben Adresse. Die Bremse je Adresse (20 Fehlversuche) trifft dann alle Gäste zugleich. Trage `GATEWAY_INNER_NETWORKS` ein (mit `network_mode: host`), oder setze einen Proxy davor und trage ihn in `GATEWAY_PROXY_ADDRESSES` ein, damit die Pforte die echte Adresse liest.
- **Journal** (Zwischendatei der Datenbank). Nach Gast-Löschungen und alle sechs Stunden leeren App und Pforte das Journal ihrer Datenbank. Reste in freien Blöcken der Platte bleiben; dagegen hilft nur eine verschlüsselte Platte.
- **Selbstlöschung durch den Gast:** Die Pforte löscht Konto, Sitzungen, Wünsche, Nachrichten, Dateien und IP-Einträge sofort. Die App löscht danach bei sich Nachrichten, Links, Fotos und Dateien des Gasts sowie alle seine Wünsche, auch die angenommenen, und die noch offenen Aufträge in der Warteschlange.

  Deine Projekte, fertigen Drucke, Kosten und der Rollenverbrauch bleiben ohne seinen Namen. Die App trägt den Gast in die **Löschliste** ein, damit ihn ein Zurückspielen einer Sicherung nicht zurückbringt.

  Sobald die App das Ereignis zur Löschung quittiert hat, entfernt die Pforte den Klarnamen daraus und leert sofort ihr Journal, damit er auch nicht mehr in `gateway.db` steht. Das Ereignis selbst bleibt bis 30 Tage nach seiner Erzeugung liegen, aber ohne Namen.

  Zum Schutz gegen eine übernommene Pforte löscht die App nur bekannte Gast-Konten und höchstens 3 je Stunde. Jede weitere Selbstlöschung kommt in eine Warteschlange und wird in der nächsten freien Stunde abgearbeitet. Nichts verfällt, und der Text für den Gast stimmt.

  Die App schreibt jeden Fall ins Ereignisprotokoll und ins Löschprotokoll (Zeit, Zähler je Teil, keine Namen, ein Jahr). Der Schalter `gateway_guest_delete` (Vorgabe an) schaltet das ab. Dann fasst die App ihre Daten nicht an, und die Pforte sagt dem Gast, dass nur sein Konto dort gelöscht wird.
- **Abgelaufenes Konto:** Löscht die Pforte ein abgelaufenes Konto, löscht die App ihren Teil auf demselben Weg wie bei einer Löschung durch den Admin (Löschliste, Löschprotokoll).
- **Löschen durch den Admin:** Zuerst löscht die Pforte (mit Zählern), dann die App, dann kommt der Eintrag in die Löschliste. Ist die Pforte nicht erreichbar, bleibt der Befehl in der Warteschlange, der Gast steht als *Löschung ausstehend* in der Liste, und jeder Abgleich versucht es erneut. Bis die Pforte antwortet, ist das Konto dort noch nicht gesperrt. Abschalten: Einstellung `gateway_delete_queue` auf 0.
- **Auskunft:** Die Auskunft für einen Gast nennt je Datenart, wo sie liegt (App, Pforte oder beide). Sie enthält den Teil der Pforte ohne Prüfwerte und Geheimnisse, Zeiten als Datum und Uhrzeit. Ist die Pforte nicht erreichbar, steht ein Hinweis darin, und die App holt den Teil nach.
- **Sicherungen und Protokolle:** Alte Sicherungen enthalten gelöschte Gäste bis zum Ende ihrer Aufbewahrung (Vorgabe: 7 tägliche, 4 wöchentliche, 12 monatliche Stände, also rund 13 Monate; dazu die NAS-Kopie und „Stand vorher“). Das Protokoll der App nennt Kontonamen bei Anmeldungen bis zu 90 Tage.

  Docker, Windows und Journal rollen ihre Konsolenprotokolle nach Größe, nicht nach Zeit. Die Löschliste speichert nur eine Nummer und einen gesalzenen (mit Zufallszusatz erzeugten) Prüfwert, nie den Namen. Jeder Gast steht nur einmal darin.
- **Kapseln:** Die App legt die Konto-Kapseln (Passwort-Prüfwert, Zwei-Faktor-Geheimnis) verschlüsselt in `gateway-capsules.json` ab, den Schlüssel in `gateway-capsule.key`. Beide liegen im selben Ordner. Mit `GATEWAY_CAPSULE_KEY_FILE` legst du den Schlüssel anderswohin. Die Kapseln stehen nur in verschlüsselten Sicherungspaketen.

  Richte darum das Sicherungs-Passwort ein, wenn du die Pforte nutzt. Gehen Pforte und App verloren und es gibt nur Sicherungen ohne Passwort, brauchen alle Gäste eine neue Einladung. Beiseitegelegte defekte Dateien (`gateway.db.broken-…`, `gateway-capsules.json.broken-…`) enthalten Gastdaten. Je drei bleiben liegen.

  Lösche sie von Hand, wenn du sie nicht mehr brauchst.
- **Datenschutzhinweis:** Die Pforte zeigt Gästen einen vollständigen Hinweis (Verantwortliche Stelle, gespeicherte Daten, Fristen, Rechte) auf den Gast-Seiten. Name und Kontakt der Werkstatt trägst du unter *Einstellungen › Drucken für andere* ein. Trage den Kontakt ein, bevor du Gäste einlädst.

  Welche Daten App und Pforte halten, listet die Vorlage [`docs/legal/PROCESSING-RECORD.md`](https://github.com/layerholm/layerholm/blob/main/docs/legal/PROCESSING-RECORD.md) (keine Rechtsberatung).

### Fehlersuche

Die Pforte schreibt eine Zeile je Vorgang in die Ausgabe (Journal, `docker logs`, Add-on-Protokoll): Anmeldungen (`login_ok`, `login_failed`, `login_blocked`), Befehle der App (`command`), Sperren der Bremse (`throttle_hit`), Scanfehler (`scan_error`), abgelehnte Sync-Anfragen (`sync_rejected`) und jeden Stand, den die App setzt (`state_set` mit Nummer des Wunschs, Stand und Revision, `state_rejected` mit dem Status).

Die Zeilen enthalten weder Namen noch Texte. Die App schreibt jeden gesendeten Stand (Stufe Info), abgelehnte Stände (der Gast sieht dann den alten Stand weiter), gelöste Wunschverbindungen und Foto-Fehler ins Ereignisprotokoll. Hat die Pforte den Stand von Wünschen abgelehnt, steht das als Hinweis oben auf der Seite *Gäste*.

Mehr dazu in [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway), Punkt „Troubleshooting the gateway“.

Aufbau und Variablen: [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

## Lizenz, Name, Veröffentlichung

- **Lizenz:** MIT (Datei `LICENSE`, im Repo-Wurzelordner und gleichlautend in `layerholm/LICENSE`; beide gleich halten). Nutzen, ändern und weitergeben ist für alle erlaubt, auch gewerblich; der Lizenzhinweis muss erhalten bleiben. Ohne Gewähr. In der App unten in Einstellungen und Hilfe verlinkt (`/license`, `/third-party`).
- **Fremde Inhalte und Marken:** `THIRD-PARTY.md` (jsQR, im Windows-Paket Node.js und WinSW, SpoolmanDB, TigerTag-Datenbank, Bambu-Meldungstexte, Shopseiten, genutzte Dienste, Markenhinweis) und [docs/legal/LICENSES.md](https://github.com/layerholm/layerholm/blob/main/docs/legal/LICENSES.md) (vollständiges Inventar).

## Anmeldung und Benutzer

- **Einrichtungscode:** Solange es kein Konto gibt, legt die App beim Start einen Code an (`XXXX-XXXX-XXXX`, Datei `setup-code.txt` im Datenordner, Modus 0600; unter Windows nur Administratoren, SYSTEM und der Dienst). Der Browser fragt ihn als ersten Schritt.

  Ohne Code geben das erste Konto, *Daten einspielen*, die Sicherungen vom NAS und von diesem Gerät sowie die Home-Assistant-Kopie die Antwort 403. Acht falsche Codes sperren die Eingabe auf diesem Gerät für zehn Minuten. Der Code bleibt über Neustarts gleich und verschwindet mit dem ersten Konto.

  Wo du ihn findest: Linux und Proxmox am Ende von `install.sh` oder mit `cat /var/lib/layerholm/setup-code.txt`; Windows auf der letzten Seite des Setups oder in `setup-code.txt` im Datenordner; Docker mit `docker logs <Container>`; Home Assistant im Reiter *Protokoll*.

  Abschalten für automatische Einrichtung und Tests: `LAYERHOLM_SETUP_CODE=0` (in `/etc/default/layerholm`, in der Umgebung des Containers oder unter Windows als Systemvariable). Nach `--reset-password` zeigt der Befehl unter Linux und Docker den neuen Code an. Unter Windows legt Layerholm ihn beim nächsten Start an.
- **Beim ersten Aufruf** fragt die App nach einem **Admin-Konto** (Name + Passwort, mind. 8 Zeichen). Danach bleibt jedes Gerät ein Jahr angemeldet. Also Handy und PC je einmal anmelden.
- **Weitere Personen:** *Einstellungen › Konto & Benutzer › + Benutzer anlegen*. Rollen:
  - **Admin**: alles.
  - **Werkstatt**: Lager, Drucke, Einkauf, Wareneingang, Zulauf; keine Einstellungen, Benutzer oder Sicherungen.
  - **Nur ansehen**: sieht Lager, Drucker und Drucke, ändert nichts. Kunden, Rechnungen, Buchhaltung, Verkaufspreise, Kalkulation, Exporte und Bankangaben bleiben verborgen. Von Druckwünschen sieht diese Rolle die Nummer statt des Titels.
- **API-Schlüssel** (Funktion *API-Schlüssel und Webhooks*, ab Werk aus): *Einstellungen › Datensicherung & Export*. Neue Schlüssel beginnen mit `lh_`. Schlüssel aus früheren Fassungen mit `ds_` gelten weiter.
- **Antworten, die ein eigenes Skript beachten sollte.** Der Text in `error` nennt jeweils den Grund.
  - `409` mit `"duplicate": true`: Den Beleg mit dieser Nummer vom selben Shop hast du schon gebucht. Willst du ihn trotzdem buchen, sende die Anfrage noch einmal mit `"allow_duplicate": true`. Ein `409` ohne `duplicate` hat andere Gründe, zum Beispiel dieselbe Buchung zweimal innerhalb von 5 Sekunden.
  - `409` beim Ausschalten eines Druckers (`POST /api/printer/power`), wenn der Text mit „Trotzdem ausschalten?“ endet: Sende die Anfrage noch einmal mit `"anyway": true`. Andere Sperren lassen sich so nicht übergehen.
  - `403` bei `POST /api/printer/power`: Ein API-Schlüssel darf keine Steckdose schalten, das geht nur mit der Anmeldung eines Admins. Außerdem muss *Einstellungen › Funktionen › Drucker aus- und einschalten* eingeschaltet sein.
  - `507`: Der Speicher ist voll, oder der Dienst darf in den Ordner nicht schreiben.
  - `503`: Schreiben oder Lesen ist gescheitert, oder ein anderes Programm sperrt die Datenbank. Behebe die Ursache und sende die Anfrage noch einmal.
- **Passwort ändern:** *Einstellungen › Konto & Benutzer › Passwort ändern* (andere Geräte werden dabei abgemeldet). Ein Admin kann jedem Benutzer ein neues Passwort geben.
- **Unverändert ohne Konto:** QR-/NFC-Links (öffnen die App, angemeldet wie gewohnt), Telegram-Bot, Waage und Chip-Leser (ESP32). Die melden sich mit dem Geräteschlüssel aus *Einstellungen › Waage* an (Kopfzeile `X-Scale-Key`).
- **Passwort vergessen und kein Admin mehr da**, im Container:
  ```
  set -a; . /etc/default/layerholm; set +a
  runuser -u layerholm -- node /opt/layerholm/server.js --reset-password
  ```
  Der Befehl löscht nur die Konten, keine Daten, und zeigt den neuen Einrichtungscode. Öffne danach die App, gib den Code ein und leg ein neues Admin-Konto an.
- **Neue, leere Installation:** nach dem Admin-Konto führt ein Einrichtungsassistent in fünf Schritten durch: Funktionen (z. B. nur Filamentlager), Drucker im Netz suchen (📡, Bambu Lab), App per QR-Code aufs Handy, Sicherung, erste Rollen. Zum Ausprobieren legt *🧪 Beispieldaten laden* erfundene Daten an. *Beispieldaten entfernen* löscht genau diese wieder.
- **Update-Prüfung** (ab Werk an; ausschalten im Einrichtungsassistenten, unter *Mehr › Status › Updates* oder *Einstellungen › Funktionen*): fragt zweimal am Tag bei den Veröffentlichungen auf der Projektseite nach einer neuen Version.

  Gibt es eine, sehen Admins das Fenster *Update verfügbar* mit den Neuerungen, dazu kommt je Version eine Meldung. GitHub sieht bei der Abfrage die Adresse deines Servers und dass Layerholm fragt, deine Daten schickt die App nicht mit. Layerholm installiert nichts von selbst.
- **Problem melden (Diagnose):** im Dialog „Diagnose aufzeichnen“ (Einstellungen › Drucker, alle Druckertypen) zeigt dir „Problem melden“ einen fertigen Text mit Version und Druckertyp für die Vorlage „Drucker-Problem (Diagnose)“ auf der Projektseite. Die Diagnose-Datei hängst du dort selbst an, die App schickt nichts.
- **Fehler melden / Wunsch äußern:** unten in der Hilfe. Die App zeigt einen fertigen Text mit Version, System und Kurzdiagnose, ohne Adressen, Namen und Schlüssel. Du kopierst ihn, ergänzt deine Beschreibung und fügst ihn auf der Issue-Seite ein (Adresse aus `package.json` → `repository` oder Umgebungsvariable `LAYERHOLM_REPO`). Die App sendet nichts selbst.

## Umstieg von älteren Fassungen

Das hier brauchst du nur, wenn du eine ältere Fassung von Layerholm hattest. Eine neue Installation überspringt den Abschnitt.

### Erstes Konto nach dem Update

Hatte deine alte Fassung noch keine Konten, fragt die App beim ersten Aufruf nach dem Update nach einem Admin-Konto.

### Neue Namen der Ordner im Datenordner

Die Unterordner und einige Dateien im Datenordner haben englische Namen bekommen. **Beim ersten Start der neuen Fassung benennt Layerholm sie selbst um.** Du musst nichts tun und nichts neu einrichten.

- Der Umzug ist ein einziges `rename` je Ordner und ändert keine Datei.
- Liegen der alte und der neue Ordner beide da, mischt Layerholm nichts: Es nimmt den neuen, lässt den alten stehen und schreibt eine Warnung ins Protokoll.
- Ein leerer, vorab angelegter neuer Ordner weicht dem alten.

| Früher | Jetzt |
|---|---|
| `kaufbelege` | `purchase-receipts` |
| `bibliothek` | `library` |
| `zeitraffer` | `timelapse` |
| `warteschlange` | `queue` |
| `druckdateien` | `printfiles` |
| `fotos` | `photos` |
| `archiv` | `archive` |
| `wunsch-fotos` | `wish-photos` |
| `quarantaene` | `quarantine` |
| `schriften` | `fonts` |
| `pforte` (Docker und Add-on) | `gateway` |
| `geraet-kennung` | `device-id` |
| `druck-grafik.png` | `print-graphic.png` |
| `hintergrund.img` | `background.img` |
| `hms-texte.json` | `hms-texts.json` |
| `pforte-kapseln.json` | `gateway-capsules.json` |
| `pforte-kapsel.key` | `gateway-capsule.key` |
| `pforte-neuaufbau.offen` | `gateway-rebuild.pending` |
| `loeschliste.json` | `delete-list.json` |
| `loeschliste.vorher.json` | `delete-list.before.json` |
| `loeschliste.log` | `delete-list.log` |
| `drucker-zertifikate.json` | `printer-certificates.json` |
| `drucker-zertifikate.json.vorher` | `printer-certificates.json.before` |
| `ha-sicherung.db` | `ha-backup.db` |
| `ha-sicherung-wiederherstellen.db` | `ha-backup-restore.db` |

Gleich geblieben sind `backups`, `clips`, `clamav` und `layerholm.db`.

Außerdem heißen diese Dateien, Ordner und Namen jetzt anders:

- Die Löschliste und die gemerkten Drucker-Zertifikate heißen seit dem 16.12.2026 `delete-list.json` und `printer-certificates.json`. Layerholm benennt sie beim Start um, der Rückweg stellt die alten Namen wieder her.
- Die Schlüsselkopie für die Pforte heißt `gateway-key.json` (vorher `pforte-schluessel.json`).
- Der Datenordner der Pforte heißt `/var/lib/layerholm-gateway` (vorher `/var/lib/layerholm-pforte`), ihre Datei `gateway.db` (vorher `pforte.db`).
- Der Sitzungs-Cookie heißt `gateway_session` (vorher `pforte_sitzung`).

Die alten Namen gelten bis zur übernächsten Fassung weiter. Das Update benennt um, `--rollback` benennt zurück. Die Netzwerkfreigabe heißt weiter `druckdateien`, und ihre Unterordner `Drucke`, `Warteschlange` und `Bibliothek` bleiben, weil du sie am PC siehst.

- **Sicherungen:** Neue Pakete heißen `layerholm-media-…`, `layerholm-complete-…` und `layerholm-migration-…`. Alte Pakete (`layerholm-medien-…`, `layerholm-komplett-…`, `layerholm-umzug-…`) mit den alten Ordnernamen spielst du weiter zurück. Layerholm legt die Dateien in die neuen Ordner.
- **Docker:** `docker-compose.yml` nennt den Host-Ordner jetzt `./data` (früher `./daten`). Hast du schon einen Ordner `daten`, behalte ihn:
  1. Trage in der neuen `docker-compose.yml` die Zeile `./daten:/data` ein (statt `./data:/data`). Du musst nichts umbenennen.
  2. Packst du ein neues Paket aus, ersetzt es deine `docker-compose.yml`. Trage die Zeile dann wieder ein.
  3. Vergisst du es, startet die App leer und sagt es auf der Einrichtungsseite („Dein Datenordner ist leer“) und im Protokoll. Lege dann **kein Konto an**: Halte Layerholm an, ändere die Zeile auf `./daten:/data` und starte neu.

  Verschiebe oder benenne nichts: `mv daten data` verschachtelt die Daten in `data/daten`, wenn `data` schon da ist. Ein NAS-Ordner, den du nach `/data/druckdateien` eingehängt hast, bleibt in Gebrauch. Layerholm legt dann `printfiles` als Verknüpfung darauf an. Hänge ihn künftig als `/data/printfiles` ein.
- **Linux und Proxmox:** `install.sh` benennt `druckdateien` und `bibliothek` selbst um, zieht den Pfad der Samba-Freigabe nach (Kopie: `smb.conf.before-printfiles`) und ändert einen Standardpfad in `/etc/default/layerholm`. Eigene Pfade bleiben.
- **Windows:** Das Setup benennt `bibliothek` in `library` um und den Datenordner der Gast-Pforte `C:\ProgramData\Layerholm-Pforte` in `Layerholm-Gateway`.
  - Das passiert nach dem Sichern der Programmdateien. Gelingt es nicht, etwa weil ein Programm den Ordner offen hält, bleibt der alte Name in Gebrauch, und ein nächstes Setup versucht es wieder.
  - `rollback-windows.ps1` und der Rückroll im Setup geben den Ordner einer vorigen Fassung mit dem alten Programmordner `pforte\` unter dem Namen `Layerholm-Pforte` zurück. Eine Fassung, die schon `gateway\` hat (zum Beispiel 07d2fcbf), liest den Ordner aus ihrer Dienstdatei; er heißt dann weiter `Layerholm-Gateway`.
  - `installation.json` und die Parameter heißen `-Data` und `-Library`. `-Daten` und `-Bibliothek` gelten als Alias weiter, ebenso `-KeinBrowser`, `-KeinDialog`, `-KeinAutostart`, `-Einrichten` und in `uninstall-windows.ps1` `-Ja`, `-DatenBehalten`, `-NodeEntfernen`. Dann erscheint der Hinweis „veraltet“, und ein Vermerk landet in `legacy-names.tsv`.
- **Zurück zur vorigen Fassung:** Unter Linux erledigt `bash install.sh --rollback --yes` die Ordner, den Datenstand und die Variablen (Kapitel 6). Von Hand gehst du bei einer vorigen Fassung von vor dem 15.12.2026 so vor:
  1. Stoppe Layerholm.
  2. Spiele die Kopie `backups/before-update-….db` (bei einem älteren Stand `vorher-update-….db`) von vor dem Umzug ein.
  3. Benenne die Ordner aus der Tabelle zurück (von rechts nach links). Unter Docker gehst du nach dem Abschnitt „Zurück zur vorigen Fassung – Docker“.
  4. Starte erst dann die alte Fassung.

### Neue Namen in der Datenbank und bei den Sicherungen

Einstellungen, Tabellen, Spalten und Sicherungsdateien haben englische Namen bekommen. **Beim ersten Start der neuen Fassung zieht Layerholm um.** Du musst nichts tun und nichts neu einrichten.

**So läuft der Umzug:**

- Vorher legt Layerholm genau eine Kopie `backups/before-update-….db` an (verschlüsselt, wenn die Verschlüsselung an ist). Ohne diese Kopie startet die Fassung gar nicht erst: Kann Layerholm sie nicht anlegen (kein Platz, Ordner nicht beschreibbar), bricht der Start mit einer Meldung ab, und die Datenbank bleibt unberührt.
- Der Umzug läuft in einer einzigen Transaktion. Bricht der Start mittendrin ab, steht die Datenbank beim nächsten Start wie vorher da, und der Umzug beginnt von vorn.
- Den Umzug erkennst du im Protokoll an der Zeile „Namen auf Englisch umgestellt“. Ein zweiter Start ändert nichts mehr.
- Update-Kopien löscht Layerholm nach 90 Tagen. Unter *Einstellungen › Speicherplatz* kannst du sie früher löschen.

**Zurück zur vorigen Fassung:** Die ältere Fassung kennt die neuen Namen in der Datenbank nicht. Dafür ist die Kopie `before-update-….db` da.

**Alte Namen, die liegen bleiben:** Gibt es nach einem Zurückspielen sowohl eine alte als auch eine neue Tabelle, Spalte oder Einstellung, legt der Umzug die alte als `<Name>_aside_<Datum>` beiseite und meldet sie unter *Mehr › Status* mit einer Anleitung. Dasselbe gilt für den Rückweg mit `--values-back`. So räumst du auf:

1. Prüfe, was beiseitesteht, und übernimm, was du brauchst.
2. Lösche den Rest mit `node lib/db/names-rollback.js --drop-aside --data <Datenordner>`, während die App steht.

Beiseitegelegte Tabellen löscht die App nach 90 Tagen selbst, Spalten und Einstellungen nicht.

**Sicherungen.** **Alte Sicherungen mit den alten Namen spielst du weiter zurück.** Das gilt für die alten Dateinamen, die alten Ordner im Paket und die alten Tabellen- und Spaltennamen in der Datenbank. Die App liest auch den alten Kopf `X-Paket-Passwort` und alle alten Dateinamen.

| Was | Jetzt | Früher |
|---|---|---|
| Medienpaket | `layerholm-media-…tar` | `layerholm-medien-…` |
| Komplettsicherung | `layerholm-complete-…tar` | `layerholm-komplett-…` |
| Umzugspaket (mit `-database-only` nur die Datenbank) | `layerholm-migration-…tar` | `layerholm-umzug-…` |
| Kopien vor Update, Zurückspielen und Rückweg | `before-…` (`before-update-…`, `before-rollback-…`) | `vorher-…` |
| Kopie für das Home-Assistant-Add-on | `ha-backup.db` | `ha-sicherung.db` |
| Kopfzeile für das Passwort | `X-Package-Password` | `X-Paket-Passwort` |
| Dateien der CSV-Ausgabe | `stock-…`, `costs-…`, `prints-…` | `lager-…`, `kosten-…`, `drucke-…` |

- Das nächtliche Paket `layerholm-JJJJ-MM-TT.tar` heißt wie vorher.
- Das Umzugspaket enthält die Datei `layerholm-migration.json`.
- **Beim Rückweg** benennt das Werkzeug die `before-…`-Dateien im Ordner `backups` zurück in `vorher-…`, damit die vorige Fassung sie als „Stand vorher“ findet.
- Die Dateien, die neben diesen Kopien liegen, heißen jetzt `.names` und `.pending` (früher `.namen` und `.offen`). Die App liest beide, der Rückweg benennt sie zurück.
- Das Add-on legt die Kopie für die Home-Assistant-Sicherung übergangsweise unter beiden Namen ab (`ha-backup.db` und `ha-sicherung.db`). Darum startet auch eine vorige Fassung des Add-ons nach dem Zurückspielen mit deinen Daten. Den alten Namen schreibt eine spätere Fassung nicht mehr.

**Einstellungsschlüssel.** Das ändert sich nur, wenn du die Schlüssel von außen ansprichst (zum Beispiel `PUT /api/settings` aus einer Automation). Verwende dann die neuen Namen. Ein alter oder unbekannter Schlüssel in `PUT /api/settings` antwortet mit 400 („Unbekannte Einstellung: …“); bei einem alten Namen nennt die Meldung den neuen.

| Alter Schlüssel | Neuer Schlüssel |
|---|---|
| `mehrfarb_name` | `multicolor_name` |
| `kamera_schleuse` | `camera_gate` |
| `kamera_abstand_s` | `camera_gap_s` |
| `kal_max_auftraege` | `cal_max_orders` |
| `kal_stunden` | `cal_hours` |
| `gast_datenschutz_kontakt` | `guest_privacy_contact` |
| `gast_kunden` | `guest_customers` |
| `gast_impressum` | `guest_imprint` |
| `gast_datenschutzerklaerung` | `guest_privacy_policy` |
| `pforte_gast_loeschen` | `gateway_guest_delete` |
| `pforte_gast_adresse` | `gateway_guest_address` |
| `pforte_loesch_tage` | `gateway_delete_days` |
| `pforte_ip_tage` | `gateway_ip_days` |
| `pforte_loesch_warteschlange` | `gateway_delete_queue` |
| `pforte_neuaufbau_auto` | `gateway_rebuild_auto` |
| `pforte_von_aussen` | `gateway_external` |
| `pforte_absicherung` | `gateway_protection` |
| `material_hilfe` | `material_help` |
| `sicherung_medien` | `backup_media` |
| `sicherung_nas_platz` | `backup_nas_space` |
| `sicherung_stufen` | `backup_levels` |
| `datenbank_beiseite` | `database_aside` |
| `belegarchiv` | `receipt_archive` |
| `belegarchiv_pass` | `receipt_archive_pass` |
| `belegarchiv_status` | `receipt_archive_status` |
| `komplett_status` | `complete_status` |
| `haftung_verkauf` | `sale_liability` |
| `nutzungsart` | `usage_type` |
| `hms_eigene_texte` | `hms_own_texts` |
| `ki_provider` | `ai_provider` |
| `nas_nach_umzug` | `nas_after_migration` |
| `ki_url` | `ai_url` |
| `ki_timeout` | `ai_timeout` |
| `ki_model` | `ai_model` |
| `ki_api_url` | `ai_api_url` |
| `ki_vision_model` | `ai_vision_model` |
| `ki_threads` | `ai_threads` |
| `ki_api_model` | `ai_api_model` |
| `ki_api_key` | `ai_api_key` |
| `beleg_ocr` | `receipt_ocr` |
| `beleg_auto` | `receipt_auto` |
| `beleg_ki_ungeschwaerzt` | `receipt_ai_unmasked` |
| `sicherung_verschluesselung` | `backup_encryption` |
| `sicherung_belege_voll` | `backup_receipts_full` |
| `sicherung_medien_ausgelassen` | `backup_media_skipped` |
| `sicherung_belege_nur_neue` | `backup_receipts_new_only` |
| `belegarchiv_stand_ziele` | `receipt_archive_targets` |
| `belegarchiv_loeschen` | `receipt_archive_delete` |
| `offsite_medien` | `offsite_media` |
| `komplett` | `complete_plan` |
| `belegarchiv` | `receipt_archive` |
| `ha_wiederhergestellt` | `ha_restored` |
| `letzte_version` | `last_version` |
| `scale_geraete` | `scale_devices` |
| `scale_lager` | `scale_stock` |
| `scale_leser_key` | `scale_reader_key` |
| `scale_stufe2` | `scale_level2` |
| `geraet_kennung` | `device_id` |
| `update_stand` | `update_state` |
| `pforte_katalog` | `gateway_catalog` |
| `pforte_notfall` | `gateway_emergency` |
| `pforte_notfall_offen` | `gateway_emergency_open` |
| `pforte_notfall_seit` | `gateway_emergency_since` |
| `pforte_integritaet` | `gateway_integrity` |
| `pforte_neuaufbau_bericht` | `gateway_rebuild_report` |
| `pforte_db_id` | `gateway_db_id` |

**Tabellen.**

| Alter Name | Neuer Name |
|---|---|
| `zubehoer_bestand` | `accessory_stock` |
| `kaufbeleg_docs` | `purchase_receipt_docs` |
| `kaufbeleg_geraete` | `purchase_receipt_devices` |
| `rechnungsnummern_vergeben` | `invoice_numbers_issued` |
| `belegarchiv_files` | `receipt_archive_files` |
| `pforte_loeschung` | `gateway_deletion` |
| `pforte_loeschprotokoll` | `gateway_deletion_log` |
| `pforte_gaeste` | `gateway_guests` |
| `pforte_sperre_wartend` | `gateway_block_pending` |
| `pforte_wunsch_ref` | `gateway_wish_ref` |
| `pforte_auskunft_offen` | `gateway_inquiry_open` |
| `pforte_loesch_wartend` | `gateway_delete_pending` |
| `pforte_loesch_zeiten` | `gateway_delete_times` |
| `ki_jobs` | `ai_jobs` |
| `ki_alias` | `ai_alias` |
| `sorte_tags` | `sort_tags` |
| `unkosten` | `overhead_contributions` |
| `pforte_dateien` | `gateway_files` |
| `pforte_geloescht` | `gateway_deleted` |

**Spalten.**

| Alte Spalte | Neue Spalte |
|---|---|
| `printer_jobs.book_grund` | `printer_jobs.book_reason` |
| `wish_messages.art` | `wish_messages.kind` |
| `wishes.modell_aus_wunsch` | `wishes.model_from_wish` |
| `wishes.gast_antwort_at` | `wishes.guest_reply_at` |
| `wishes.werkstatt_gelesen_bis` | `wishes.workshop_read_until` |
| `users.gesperrt_at` | `users.blocked_at` |
| `users.verlaengert_at` | `users.extended_at` |
| `users.dauerhaft` | `users.permanent` |
| `users.kennwort_stark` | `users.password_strong` |
| `customers.kundenart` | `customers.customer_type` |
| `hotends.platz` | `hotends.tool_slot` |
| `hotends.platz_fach` | `hotends.slot_compartment` |
| `hotends.wechsler` | `hotends.changer` |
| `hotends.vermisst` | `hotends.missing` |
| `locations.materialien` | `locations.materials` |
| `locations.nur_status` | `locations.only_status` |
| `locations.nur_zubehoer` | `locations.only_accessories` |
| `printers.kamera_url` | `printers.camera_url` |
| `purchase_receipt_devices.beleg_id` | `purchase_receipt_devices.receipt_id` |
| `purchase_receipt_devices.inklusive` | `purchase_receipt_devices.included` |
| `spools.wiegen_g` | `spools.weigh_g` |
| `wishes.gast_antwort` | `wishes.guest_reply` |
| `wishes.gast_hinweis` | `wishes.guest_hint` |
| `wishes.gesehen` | `wishes.seen` |
| `wishes.farben_mehr` | `wishes.more_colors` |
| `wishes.zweck` | `wishes.purpose` |
| `wishes.wunsch_bis` | `wishes.wanted_by` |
| `wishes.gast_gelesen_bis` | `wishes.guest_read_until` |
| `wishes.abhol_hinweis` | `wishes.pickup_hint` |
| `wishes.abholbereit` | `wishes.ready_for_pickup` |
| `wishes.foto_fertig` | `wishes.finished_photo` |
| `wishes.foto_fertig_gesendet` | `wishes.finished_photo_sent` |
| `wishes.termin_tag` | `wishes.appointment_day` |
| `wishes.termin_zeit` | `wishes.appointment_time` |
| `wishes.termin_von` | `wishes.appointment_by` |
| `wishes.termin_stand` | `wishes.appointment_state` |
| `wishes.pforte_gesendet` | `wishes.gateway_sent` |
| `wishes.pforte_msg_bis` | `wishes.gateway_msg_until` |
| `wishes.pforte_nachr_bis` | `wishes.gateway_guest_msg_until` |
| `wishes.pforte_ref` | `wishes.gateway_ref` |
| `wishes.pforte_rev` | `wishes.gateway_rev` |
| `wish_messages.von` | `wish_messages.sender` |
| `wish_messages.pforte_id` | `wish_messages.gateway_id` |
| `wish_images.pforte_id` | `wish_images.gateway_id` |
| `wish_images.message_pforte_id` | `wish_images.message_gateway_id` |
| `calib.sorte_key` | `calib.sort_key` |
| `sort_tags.sorte_key` | `sort_tags.sort_key` |
| `invoice_numbers_issued.vergeben_at` | `invoice_numbers_issued.issued_at` |
| `trash.zurueck_am` | `trash.restored_at` |
| `gateway_deletion.pforte_zaehler` | `gateway_deletion.gateway_counter` |
| `gateway_delete_pending.vorgemerkt_am` | `gateway_delete_pending.marked_at` |
| `gateway_deletion.art` | `gateway_deletion.kind` |
| `gateway_deletion.app_teil` | `gateway_deletion.app_part` |
| `gateway_deletion.seit` | `gateway_deletion.since` |
| `gateway_deletion.versuche` | `gateway_deletion.attempts` |
| `gateway_deletion.letzter_fehler` | `gateway_deletion.last_error` |
| `gateway_delete_pending.zaehler` | `gateway_delete_pending.counters` |
| `gateway_guests.einladung_bis` | `gateway_guests.invitation_until` |
| `gateway_guests.laeuft_ab_am` | `gateway_guests.expires_at` |
| `gateway_guests.dauerhaft` | `gateway_guests.permanent` |
| `gateway_guests.konto_id` | `gateway_guests.account_id` |
| `gateway_guests.angelegt_am` | `gateway_guests.account_created_at` |
| `gateway_guests.konto_tage` | `gateway_guests.account_days` |
| `gateway_deletion_log.zeit` | `gateway_deletion_log.time` |
| `gateway_deletion_log.art` | `gateway_deletion_log.kind` |
| `gateway_deletion_log.konto_nr` | `gateway_deletion_log.account_no` |
| `gateway_deletion_log.pforte` | `gateway_deletion_log.gateway` |
| `gateway_deletion_log.liste` | `gateway_deletion_log.listed` |
| `gateway_deletion_log.hinweis` | `gateway_deletion_log.notice` |
| `gateway_block_pending.seit` | `gateway_block_pending.since` |
| `gateway_block_pending.versuche` | `gateway_block_pending.attempts` |
| `gateway_block_pending.letzter_fehler` | `gateway_block_pending.last_error` |
| `gateway_delete_times.zeit` | `gateway_delete_times.time` |
| `gateway_inquiry_open.seit` | `gateway_inquiry_open.since` |
| `gateway_inquiry_open.grund` | `gateway_inquiry_open.reason` |
| `gateway_files.datei_id` | `gateway_files.file_id` |
| `gateway_files.ergebnis` | `gateway_files.result` |
| `gateway_files.grund` | `gateway_files.reason` |
| `gateway_files.gemeldet` | `gateway_files.reported` |
| `gateway_files.versuche` | `gateway_files.attempts` |
| `gateway_files.groesse` | `gateway_files.size_bytes` |
| `gateway_deleted.erledigt` | `gateway_deleted.done` |

**Auswirkung auf Skripte.** Die API zeigt Spalten unter ihrem Spaltennamen. Darum ändern sich dort Felder:

- `GET /api/wishes` liefert `guest_reply_at`, `model_from_wish` und `workshop_read_until` statt `gast_antwort_at`, `modell_aus_wunsch` und `werkstatt_gelesen_bis`. Dasselbe gilt für jede andere umbenannte Spalte der Tabelle oben, soweit eine Antwort sie zeigt.
- Der Datenexport `/api/comfort/all.zip` (alt `/api/komfort/alles.zip`) benennt die CSV-Dateien nach den neuen Tabellennamen (zum Beispiel `gateway_guests.csv`, `invoice_numbers_issued.csv`) und trägt die neuen Spaltenköpfe. Liest du die ZIP mit einem Programm, stelle das um. Die Datei `LIESMICH.txt` im ZIP führt die umbenannten Tabellen und Spalten als Liste „alt → neu“.

Die Oberfläche der App nutzt die alten Felder nicht mehr.

**Gast-Pforte.** Die Spalten und Tabellen der Gast-Pforte in der App-Datenbank (Gästeliste, Löschwarteschlange, Löschprotokoll, wartende Sperren, Dateiliste) heißen ebenfalls neu. Die Pforte selbst und ihre Datenbank bleiben, wie sie sind.

- Die Antworten von `GET /api/gateway/status` (`loeschung_offen`) tragen die neuen Namen `kind`, `since`, `attempts`, `last_error` und `app_part`.
- Die Antworten von `GET /api/gateway/deletion-log` tragen die neuen Namen `time`, `account_no`, `gateway`, `listed` und `notice`.
- Die Gästeliste `GET /api/gateway/guests` behält ihre Feldnamen.

**Wünsche.** Die Spalten der Wünsche, ihrer Nachrichten und Fotos (Pforte, Abholung, Termin) heißen ebenfalls neu.

- Die Verbindung zur Gast-Pforte bleibt, wie sie ist: Pforte und App tauschen dieselben Felder wie bisher aus, eine ältere Pforte arbeitet mit der neuen App weiter.
- In den Anfragen an `POST /api/wishes` und `PUT /api/wishes/<id>` gelten die alten Feldnamen (`zweck`, `farben_mehr`, `wunsch_bis`, `gesehen`) weiter. Die Antworten tragen nur die neuen.
- Die Einstellung `komplett` bleibt unverändert (sie steht als Objekt in der API). Sie zieht in einem späteren Schritt um. Das Beleg-Archiv (`receipt_archive`) hat seine neuen Wörter schon, siehe den nächsten Abschnitt.

### Neue Wörter in gespeicherten Einstellungen

Einige gespeicherte Wörter in den Einstellungen sind jetzt englisch. **Beim ersten Start der neuen Fassung stellt Layerholm sie um** (Namensstand 17). Du musst nichts tun. Die Sicherung `before-update-….db` und der Rückweg gelten wie im Abschnitt „Neue Namen in der Datenbank und bei den Sicherungen“. Rechnungsnummern, Zähler und fertige Rechnungen bleiben unberührt. Alte Sicherungen spielst du weiter zurück.

Das betrifft dich nur, wenn du Einstellungen, Webhooks oder die KI-Schnittstelle (MCP) von außen ansprichst. Alte Wörter nimmt Layerholm in Anfragen weiter an. Antworten und Webhooks tragen nur die neuen.

| Wo | Alt | Neu |
|---|---|---|
| Beleg-Archiv, Felder | `ziel`, `belege`, `kunden` | `destination`, `receipts`, `customers` |
| Beleg-Archiv, Ziel | `eigen` | `own` |
| Beleg-Archiv, Zeitplan | `beleg`, `taeglich`, `woechentlich`, `hand` | `receipt`, `daily`, `weekly`, `manual` |
| Meldungsarten, Telegram-Gruppe, Webhook-Ereignisse | `mahnung` | `dunning` |
| | `pforte` | `gateway` |
| | `pforte_sicherheit` | `gateway_security` |
| | `zertifikat` | `certificate` |
| | `belegarchiv` | `receipt_archive` |
| KI-Anbieter (`ai_provider`) | `aus` | `off` |
| Rechnungsliste und Mahnliste, Filter `status` | `offen`, `teilbezahlt`, `ueberfaellig`, `bezahlt`, `storniert`, `erstattung`, `erledigt`, `korrektur` | `open`, `partly_paid`, `overdue`, `paid`, `cancelled`, `refund_due`, `done`, `correction` |
| MCP-Werkzeuge | `lager_suchen`, `lager_uebersicht`, `drucker_status`, `warteschlange`, `drucke_letzte`, `einkaufszettel`, `einkaufszettel_hinzufuegen` | `stock_search`, `stock_overview`, `printer_status`, `print_queue`, `recent_prints`, `shopping_list`, `shopping_list_add` |

Die Auskunftsdatei nach Art. 15 DSGVO (*Kunden › Auskunft herunterladen*) hat englische Schlüssel (zum Beispiel `customer`, `orders`, `receipts`). Die Beschriftungen für den Kunden bleiben deutsch. Der Webhook-Kopf `X-Layerholm-Event` nennt die neuen Ereigniswörter, gespeicherte Webhooks stellt der Umzug selbst um.

### Neue Namen der Umgebungsvariablen

Die Umgebungsvariablen haben englische Namen bekommen. **Die alten Namen gelten weiter.**

- Beim Start schreibt Layerholm je alter Variable eine Zeile ins Protokoll („veraltet, bitte … verwenden“) und nimmt ihren Wert.
- Setzt du beide Namen, gilt der neue, auch wenn er leer ist oder in einer anderen Quelle steht (Umgebung oder Datei). Den alten ignoriert Layerholm.
- Bestehende Einstellungsdateien (`/etc/default/layerholm`, `gateway.env`, Dienstdateien, `docker-compose.yml`) musst du nicht ändern. Neue Installationen schreiben die neuen Namen.
- **Auf Linux und Proxmox stellt `install.sh` die Einstellungsdateien beim Update selbst um.** Das gilt für `/etc/default/layerholm` und `gateway.env`. Der Wert bleibt, die alte Zeile wird durch die neue ersetzt. Daneben liegt die Kopie `<Datei>.before-rename`. Steht der neue Name schon in der Datei, fällt die alte Zeile weg.
- Windows-Setup, Docker und das Home-Assistant-Add-on schreiben keine alten Namen. Dort ändert sich nichts.

Die Tabelle steht auch in `shared/legacy-env.tsv`.

| Alter Name | Neuer Name | Gilt für |
|---|---|---|
| `KI_PYTHON` | `LAYERHOLM_PYTHON` | App |
| `DRUCKORDNER_PRIVAT` | `PRINTFILES_PRIVATE` | App |
| `DATENORDNER_WARNUNG` | `DATA_FOLDER_WARNING` | App |
| `KOERPER_LEERLAUF_MS` | `BODY_IDLE_MS` | App |
| `KOERPER_ANLAUF_MS` | `BODY_STARTUP_MS` | App |
| `JSON_KOERPER_FRIST_MS` | `JSON_BODY_DEADLINE_MS` | App |
| `AMS_RAUS_MS` | `AMS_OUT_MS` | App |
| `LAYERHOLM_KAMERA_DIAGNOSE` | `LAYERHOLM_CAMERA_DIAGNOSIS` | App |
| `LAYERHOLM_DIAGNOSE_KURZ` | `LAYERHOLM_DIAGNOSIS_SHORT` | App |
| `LAYERHOLM_ENV_DATEI` | `LAYERHOLM_ENV_FILE` | App |
| `PFORTE_AKTIV` | `GATEWAY_ENABLED` | Gast-Pforte |
| `PFORTE_ONLY` | `GATEWAY_ONLY` | Gast-Pforte |
| `PFORTE_PORT` | `GATEWAY_PORT` | Gast-Pforte |
| `PFORTE_HOST` | `GATEWAY_HOST` | Gast-Pforte |
| `PFORTE_SYNC_PORT` | `GATEWAY_SYNC_PORT` | Gast-Pforte |
| `PFORTE_SYNC_HOST` | `GATEWAY_SYNC_HOST` | Gast-Pforte |
| `PFORTE_DATA_DIR` | `GATEWAY_DATA_DIR` | Gast-Pforte |
| `PFORTE_FENSTER_SEK` | `GATEWAY_WINDOW_SEC` | Gast-Pforte |
| `PFORTE_MAX_KOERPER` | `GATEWAY_MAX_BODY` | Gast-Pforte |
| `PFORTE_EREIGNIS_SEITE` | `GATEWAY_EVENT_PAGE` | Gast-Pforte |
| `PFORTE_PROXY` | `GATEWAY_PROXY` | Gast-Pforte |
| `PFORTE_COOKIE_SECURE` | `GATEWAY_COOKIE_SECURE` | Gast-Pforte |
| `PFORTE_PROXY_ADRESSEN` | `GATEWAY_PROXY_ADDRESSES` | Gast-Pforte |
| `PFORTE_HTTP_VON_AUSSEN_ERLAUBEN` | `GATEWAY_ALLOW_HTTP_FROM_OUTSIDE` | Gast-Pforte |
| `PFORTE_DOCKER` | `GATEWAY_DOCKER` | Gast-Pforte |
| `PFORTE_INNEN_NETZE` | `GATEWAY_INNER_NETWORKS` | Gast-Pforte |
| `PFORTE_DB_DEFEKT_BEISEITE` | `GATEWAY_BROKEN_DB_ASIDE` | Gast-Pforte |
| `PFORTE_APP_DATEN` | `GATEWAY_APP_DATA` | Gast-Pforte |
| `PFORTE_DATEIEN` | `GATEWAY_FILES` | Gast-Pforte |
| `PFORTE_DATEI_MAX_MB` | `GATEWAY_FILE_MAX_MB` | Gast-Pforte |
| `PFORTE_DATEIEN_PLATZ_MB` | `GATEWAY_FILES_SPACE_MB` | Gast-Pforte |
| `PFORTE_DATEI_TAG_MB` | `GATEWAY_FILE_DAY_MB` | Gast-Pforte |
| `PFORTE_DATEI_UPLOADS_JE_TAG` | `GATEWAY_FILE_UPLOADS_PER_DAY` | Gast-Pforte |
| `PFORTE_DATEI_APP_STILL_STUNDEN` | `GATEWAY_FILE_APP_SILENT_HOURS` | Gast-Pforte |
| `PFORTE_CLAMD` | `GATEWAY_CLAMD` | Gast-Pforte |
| `PFORTE_CLAMD_STRENG` | `GATEWAY_CLAMD_STRICT` | Gast-Pforte |
| `PFORTE_CLAMD_MAX_MB` | `GATEWAY_CLAMD_MAX_MB` | Gast-Pforte |
| `PFORTE_URL` | `GATEWAY_URL` | App |
| `PFORTE_SCHLUESSEL` | `GATEWAY_KEY_FILE` | App |
| `PFORTE_KAPSEL_SCHLUESSEL_DATEI` | `GATEWAY_CAPSULE_KEY_FILE` | App |
| `PFORTE_TAKT_MS` | `GATEWAY_INTERVAL_MS` | App |
| `LAYERHOLM_WURZEL` | `LAYERHOLM_ROOT` | Installation (install.sh, Skripte) |
| `PFORTE_AN` | `WITH_GATEWAY` | Installation (install.sh, Skripte) |
| `NO_PFORTE` | `NO_GATEWAY` | Installation (install.sh, Skripte) |
| `MIT_CLAMD` | `WITH_CLAMD` | Installation (install.sh, Skripte) |
| `MIT_PROXY` | `WITH_PROXY` | Installation (install.sh, Skripte) |
| `SMB_TROTZDEM` | `SMB_FORCE` | Installation (install.sh, Skripte) |
| `PROBE_SEKUNDEN` | `PROBE_SECONDS` | Installation (install.sh, Skripte) |
| `STABIL_SEKUNDEN` | `STABLE_SECONDS` | Installation (install.sh, Skripte) |
| `PFORTE_PROBE_SEKUNDEN` | `GATEWAY_PROBE_SECONDS` | Installation (install.sh, Skripte) |
| `GESUND_HOST` | `HEALTH_HOST` | Installation (install.sh, Skripte) |
| `GESUND_PORT` | `HEALTH_PORT` | Installation (install.sh, Skripte) |

### Neue Namen der API-Pfade

Die Pfade der Schnittstelle haben englische Namen bekommen. **Die alten Pfade gelten weiter.** Du musst die Adressen in Skripten, Kurzbefehlen, Home-Assistant-Regeln und gedruckten Etiketten nicht ändern.

- Layerholm schreibt alte Pfade am Eingang auf den neuen Namen um, noch vor jeder Prüfung. Anmeldung, Rolle, Schutz vor fremden Seiten und abgeschaltete Funktionen gelten für alte und neue Pfade gleich.
- Es gibt keine Weiterleitung, auch ein `POST` mit Inhalt kommt an.
- Die Felder in den Antworten ändern sich teils doch (siehe „Auswirkung auf Skripte“ im Abschnitt über die Datenbank).

Damit du siehst, welche Aufrufe du irgendwann umstellen kannst, schreibt Layerholm je Pfadform höchstens eine Zeile pro Stunde ins Protokoll („Alter API-Pfad … ist veraltet“), insgesamt höchstens 50 Zeilen pro Stunde. Zahlen, Schlüssel und freie Pfadteile zählen als `*`. Die Tabelle der Pfade liegt in `lib/http/api-aliases.tsv`.

Auch einige Feldnamen in Anfragen sind neu: `period` statt `zeitraum`, dazu `ai_unredacted`, `liability_confirmed`, `devices`, `confirmation` und `with_linked`. Alte Namen nimmt die App weiter an und zählt sie unter *Mehr › Status › Alte Namen*.

Die Spalte „Dauerhaft“ nennt Pfade, die Dritte aufrufen oder die in gedruckten Unterlagen stehen: Exporte, das Umzugspaket, Etikettendateien, Rechnungen und die Schnittstelle für API-Schlüssel. Für sie ist kein Ende vorgesehen. Bei den anderen gilt dasselbe, aber ohne Zusage.

Nicht umbenannt sind:

- `/api/v1` (Spoolman), `/api/scale`, `/api/spooltag` und `/sync/…`
- die Seiten der Pforte für Gäste und die eigene Schnittstelle der Pforte
- die Adressen im Browser (`#settings`, `#guests`) und die Seitenadressen wie `/a/<Schlüssel>` oder `/R/7`
- die Namen der Parameter in der Adresse

Die Felder in den Antworten heißen dort neu, wo die Spalte der Datenbank umbenannt wurde. Der Pfad `/api/unkosten` heißt jetzt `/api/overhead_contributions` (die Tabelle der Unkostenbeiträge), der alte gilt weiter.

Bei Bereichen mit Unterpfaden gilt die Spalte „Unterpfade“ für jeden Teil hinter dem Bereich. Nummern und Schlüssel bleiben unberührt.

| Alter Bereich | Neuer Bereich | Unterpfade (alt → neu) | Dauerhaft |
|---|---|---|---|
| `/api/public` | `/api/public` | `auftrag` → `order` | nein |
| `/api/alerts` | `/api/alerts` | `speicher` → `storage` | nein |
| `/api/profiles` | `/api/profiles` | `abdeckung` → `coverage` | nein |
| `/api/belegarchiv` | `/api/receipt-archive` | – | nein |
| `/api/blick` | `/api/glance` | – | nein |
| `/api/diagnose` | `/api/diagnosis` | `abbrechen` → `cancel`, `datei` → `file` | nein |
| `/api/druckplus` | `/api/printplus` | `modelle` → `models`, `galerie` → `gallery`, `profil` → `profile`, `statistik` → `stats`, `uebersicht` → `overview` | nein |
| `/api/emptyspools` | `/api/emptyspools` | `abgang` → `outflow` | nein |
| `/api/etikettendrucker` | `/api/label-printers` | `drucken` → `print` | nein |
| `/api/export` | `/api/export` | `drucke.csv` → `prints.csv`, `kosten.csv` → `costs.csv`, `lager.csv` → `stock.csv` | ja |
| `/api/farbtabelle` | `/api/color-table` | – | nein |
| `/api/inventur` | `/api/stocktaking` | – | nein |
| `/api/kaufbeleg` | `/api/purchase-receipts` | `auslesen` → `parse`, `beleg` → `receipt`, `datei` → `file` | nein |
| `/api/ki` | `/api/ai` | – | nein |
| `/api/komfort` | `/api/comfort` | `bericht` → `report`, `etikett` → `label`, `leiste` → `tabbar`, `startseite` → `startpage`, `alles.zip` → `all.zip` | ja |
| `/api/labels` | `/api/labels` | `anlegen` → `create`, `bogen.html` → `sheet.html`, `deckel.3mf` → `cap.3mf`, `etikett.svg` → `label.svg`, `fach.3mf` → `compartment.3mf`, `muster.3mf` → `sample.3mf`, `teil.svg` → `part.svg` | ja |
| `/api/lagerplus` | `/api/stockplus` | `aufraeumen` → `tidy`, `charge` → `batch`, `preise` → `prices`, `reste` → `remnants`, `sorte` → `sort`, `sorten` → `sorts`, `vergleich` → `compare`, `verliehen` → `lent` | nein |
| `/api/library` | `/api/library` | `neu` → `new` | nein |
| `/api/mail` | `/api/mail` | `beleg` → `receipt` | nein |
| `/api/pforte` | `/api/gateway` | `gaeste` → `guests`, `katalog` → `catalog`, `vorschau` → `preview`, `loeschprotokoll` → `deletion-log`, `neuaufbau` → `rebuild`, `notfall` → `emergency`, `zugang` → `access`, `wunsch` → `wish`, `abholung` → `pickup`, `foto` → `photo` | nein |
| `/api/power` | `/api/power` | `ha-steckdosen` → `ha-outlets` | nein |
| `/api/printer` | `/api/printer` | `amsfach` → `ams-slot`, `amsoffen` → `ams-open`, `verbleib` → `remaining` | nein |
| `/api/purchases` | `/api/purchases` | `zulauf` → `inflow` | nein |
| `/api/rechnung` | `/api/invoices` | `gutschrift` → `credit-note`, `mahnung` → `reminder`, `mahnungen` → `reminders`, `mahnliste` → `reminder-list`, `storno` → `cancel`, `zahlung` → `payment`, `angebot` → `quote`, `auswahl` → `selection`, `buch` → `ledger`, `buch.csv` → `ledger.csv`, `offen` → `open`, `projekt` → `project`, `pruefen` → `check`, `steuerart` → `tax-mode` | ja |
| `/api/reparatur` | `/api/repairs` | `teil` → `part` | nein |
| `/api/rueckverfolgung` | `/api/traceback` | – | nein |
| `/api/schnittstelle` | `/api/interface` | – | ja |
| `/api/sicherheit` | `/api/safety` | `notaus` → `emergency-stop`, `rauch` → `smoke`, `trockner` → `dryer` | nein |
| `/api/sicherung` | `/api/backup-plan` | `komplett` → `full`, `schaetzen` → `estimate`, `platz` → `space`, `verschluesselung` → `encryption`, `verschluesselung-einrichten` → `encryption-setup`, `verschluesselung-aendern` → `encryption-change`, `verschluesselung-pruefen` → `encryption-check`, `verschluesselung-code-setzen` → `encryption-code-set`, `verschluesselung-code-neu` → `encryption-code-new`, `verschluesselung-aus` → `encryption-off` | nein |
| `/api/sorte` | `/api/sort-card` | `liste` → `list`, `von` → `from` | nein |
| `/api/status` | `/api/status` | `kamera` → `camera`, `virenscan` → `virus-scan` | nein |
| `/api/storage` | `/api/storage` | `dateien` → `files` | nein |
| `/api/teilrollen` | `/api/partial-spools` | – | nein |
| `/api/umzug` | `/api/migration` | `ha-kopie` → `ha-copy`, `einspielen` → `restore`, `liste` → `list`, `stand` → `state` | ja |
| `/api/unkosten` | `/api/overhead_contributions` | – | nein |
| `/api/verkauf` | `/api/sales` | `dsgvo` → `gdpr`, `jahr.csv` → `year.csv`, `namen` → `names`, `kalender` → `calendar`, `tag` → `day`, `kunden` → `customers`, `personen` → `people`, `jahre` → `years`, `tafel` → `board` | ja |
| `/api/waskostet` | `/api/what-costs` | `datei` → `file`, `optionen` → `options` | nein |
| `/api/wishes` | `/api/wishes` | `auskunft` → `data-info`, `termin` → `appointment`, `projekt` → `project`, `rueckfrage` → `question`, `druckdatei` → `printfile`, `foto` → `photo` | nein |
| `/api/zeitraffer` | `/api/timelapse` | – | nein |
| `/api/zubehoer` | `/api/accessories` | `bestand` → `stock`, `entnahme` → `withdrawal`, `zusammenlegen` → `merge` | nein |
| `/api/zusatzfelder` | `/api/extra-fields` | – | nein |
