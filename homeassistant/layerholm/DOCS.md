# Layerholm

Seit Version 2026.2 heißen die Erweiterungen von Home Assistant Apps (früher Add-ons). Diese Anleitung sagt weiter „Add-on“, weil ältere Fassungen so heißen.

Was hier steht: was das Add-on ist, wie du es einrichtest und welche Optionen es hat. Was woanders steht: Bedienung der App in der Hilfe der App, im Heft „Schnellstart“ und im Handbuch, Einrichtung auf anderen Systemen in `INSTALLATION.md` im Projekt.

Die Werkstatt-App für 3D-Drucker: Filamentlager, Drucker und AMS live (Bambu Lab, Klipper, OctoPrint, PrusaLink),
Druckkosten, Einkauf, Wartung, Warteschlange und Modell-Bibliothek.

## Hinweis zur Nutzung

Layerholm wird privat und ohne Geschäftstätigkeit bereitgestellt: kostenlos, ohne Spenden, Werbung, bezahlten Support und Datenerhebung. Wer es gewerblich nutzt, etwa für Verkäufe, tut das auf eigenes Risiko und ist selbst für Rechnungen, Steuern, Datenschutz und verkaufte Teile verantwortlich. Das ist keine Rechtsberatung (Einzelheiten: [`docs/legal/DISCLAIMER.md`](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md) im Projekt).

## Installieren

Zwei Wege:

- **Über die Repository-Adresse:** *Einstellungen › Apps › App installieren › ⋮ › Repositories* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store › ⋮ › Repositories*), Adresse `https://github.com/layerholm/layerholm` eintragen. Home Assistant holt ein fertiges Abbild von ghcr.io (Intel/AMD und ARM 64 Bit) und baut nichts. Dieser Weg lief in einer Test-VM (Intel/AMD), auf ARM ist er ungeprüft.
- **Aus dem Paket** `layerholm-ha-addon.tar.gz`: Home Assistant baut das Add-on dann auf dem Gerät.
  1. Installiere das Add-on *Samba share* und starte es.
  2. Lade das Paket herunter, entpacke es am PC und kopiere den Ordner `layerholm` nach `\\<Home-Assistant-IP>\addons` (das ist `/addons/local`).
  3. Öffne *Einstellungen › Apps › App installieren › ⋮ › Nach Updates suchen* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store*). Unter „Lokale Add-ons“ erscheint **Layerholm**.
  4. Tippe auf **Installieren** (das dauert einige Minuten) und danach auf **Starten**.

Das fertige Abbild enthält Pakete unter GPL. Die Liste mit Lizenzen und dem Quelltext-Angebot liegt im Abbild unter `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`, die Lizenz von Layerholm unter `/app/LICENSE`.

## Start

1. Add-on starten, dann **Web-Oberfläche öffnen** (oder im Browser `http://<Home-Assistant-IP>:3000`).
2. Beim ersten Aufruf fragt Layerholm den Einrichtungscode. Du liest ihn im Reiter **Protokoll** des Add-ons (Zeile „Einrichtungscode für das erste Konto“). Danach legst du das Admin-Konto an.
3. Auf dem Handy die Adresse öffnen. Als eigene App läuft Layerholm am Handy nur über HTTPS.

Die Seitenleiste von Home Assistant (Ingress) wird nicht unterstützt. Layerholm läuft unter eigenem Port.

## Daten

- Datenbank, Sicherungen, Fotos, Archiv, Bibliothek: im Add-on-Speicher (`/data`). Datenbank, Fotos, Archiv und Bibliothek sind in jeder
  Home-Assistant-Sicherung enthalten; die eigenen Sicherungen der App (`/data/backups`) und die Virensignaturen nicht. Sonst steckte
  jede Nachtsicherung noch einmal in jeder HA-Sicherung. Die Datenbank steckt als saubere Kopie (`ha-backup.db`) in der
  HA-Sicherung: Die App schreibt sie unmittelbar vor jeder HA-Sicherung und läuft dabei weiter. Nach dem Wiederherstellen aus der
  HA-Sicherung übernimmt sie diese Kopie beim Start. **Ist die Verschlüsselung der Sicherungen an, ist auch die Kopie verschlüsselt:** Die App übernimmt sie dann nicht von selbst, sondern legt sie als `ha-backup-restore.db` bereit (Zeile im Protokoll). Auf der Einrichtungsseite die Kopie mit dem Passwort oder dem Wiederherstellungscode einspielen; vorher kannst du dich nicht anmelden. Für eine Kopie außer Haus: Einstellungen › Datensicherung & Export › NAS-Kopie.
- **Wiederherstellen aus der HA-Sicherung:** Home Assistant leert dabei den Add-on-Speicher. Die eigenen Sicherungen der App
  (Nachtpakete, „Stand vorher“) sind danach weg. Ältere Stände gibt es dann nur noch auf dem NAS (Einstellungen › Datensicherung & Export ›
  „Sicherungen auf dem NAS anzeigen“). Am Tag der Wiederherstellung setzt die automatische NAS-Kopie aus, damit das Paket
  des alten Stands das gute Paket von heute auf dem NAS nicht ersetzt.
- **Druckdateien** liegen im Ordner `share/layerholm`. Mit dem Samba-Add-on ist das am PC das Netzlaufwerk
  `\\<Home-Assistant-IP>\share\layerholm`. Dorthin geslicte Dateien exportieren; in den Unterordner `Warteschlange`
  gelegte Dateien kommen in die Warteschlange.

## Update

Hast du das Add-on über die Repository-Adresse installiert, tippst du auf der Add-on-Seite auf **Aktualisieren**, sobald eine neue Version erscheint.

Hast du es aus dem Paket installiert:

1. Neues Paket `layerholm-ha-addon.tar.gz` am PC entpacken, den Ordner `layerholm` in die Freigabe `\\<Home-Assistant-IP>\addons`
   kopieren und vorhandene Dateien ersetzen. Die Freigabe zeigt auf den Ordner `/addons/local` (im Add-on-Speicher von
   Home Assistant OS `/data/apps/local`); ein Ordner direkt in `/addons` wird nicht gefunden.
2. *Einstellungen › Apps › App installieren › ⋮ › Nach Updates suchen* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store*).
3. Auf der Add-on-Seite **Aktualisieren** (erscheint kein Knopf: *⋮ › Neu bauen*). Die Daten bleiben erhalten.

**Vorher eine Sicherung machen** (*Einstellungen › System › Sicherungen › Sicherung erstellen › Teilsicherung › Layerholm*).
Das ist der Rückweg: Startet die neue Fassung nicht, *Sicherungen › diese Sicherung › Layerholm wiederherstellen*. Das setzt
Add-on-Version und Daten zurück. Einen automatischen Rückweg gibt es im Add-on nicht; der Supervisor startet eine ausgefallene
App nur neu, wenn der Schalter *Watchdog* an ist, und zeigt den Ausfall an. Nach dem Wiederherstellen fehlen die eigenen Sicherungen der App (siehe oben).

## Steckdosen aus Home Assistant

Statt einer IP-Adresse kannst du in Layerholm jede Steckdose eintragen, die Home Assistant kennt, egal von welchem Hersteller. Das Add-on hat den Zugang schon, du trägst weder Adresse noch Schlüssel ein. Nur Admins sehen die Auswahl.

1. In Layerholm *Einstellungen › Strom & Steckdosen* öffnen.
2. **🏠 Aus Home Assistant wählen** antippen.
3. Misst die Steckdose Strom, hake sie oben an. Misst sie nicht, öffne *Nur schalten, ohne Messung*, suche ihren Namen und hake sie an.
4. **Übernehmen**, dann **Speichern**.
5. Bei der Dose *Drucker* (oder dein AMS) wählen und wieder speichern.

Ohne Messung steht „misst nicht“ statt Watt. Die App schaltet die Dose. Stromverlauf, Strom je Druck und Strom beim Trocknen fehlen dann, und die AMS-Dose erkennt die App nicht. Für die Druckkosten rechnet sie mit der Watt-Angabe des Druckers. Beim Leerlauf schaltet sie nur aus, wenn der Drucker seinen Zustand und alle Temperaturen meldet.

⚠ Tasmota, FRITZ!DECT und Home Assistant als Steckdose: Nicht an echtem Gerät geprüft. Automatisches Ausschalten nach Leerlauf: Nicht an echtem Gerät geprüft.

## Sicherungen verschlüsseln

Unter *Einstellungen › Datensicherung & Export* lassen sich die Sicherungspakete mit einem Passwort verschlüsseln; die Kopie für die HA-Sicherung (`ha-backup.db`) ist dann mitverschlüsselt. Du bekommst einmal einen Wiederherstellungscode. **Passwort und Wiederherstellungscode weg = Sicherung weg.** Bewahre beides getrennt von Home Assistant auf.

## Gast-Zugang

Der Gast-Zugang ist im Add-on enthalten und ab Werk aus. Gäste brauchen HTTPS, auch im eigenen WLAN (siehe „HTTPS-Proxy für die Gäste“ weiter unten). Er läuft als zweiter Prozess im selben Container, unter dem Benutzer `gateway` (früher `pforte`), mit eigenen Daten in `/data/gateway` (früher `/data/pforte`; der Start benennt den Ordner selbst um).

- **Gäste gibt es nur über den Gast-Zugang.**
- **Einschalten:** Option `guest_gateway` auf der Konfigurationsseite. Früher hieß sie `gast_pforte`. Hattest du sie eingeschaltet, übernimmt das Add-on die Einstellung beim ersten Start nach dem Update selbst. Port 3101 bleibt zu, er gehört der App.
- **Adresse für Gäste:** Die Anmeldeseite liegt unter `/guest`. Alte Links mit `/gast` funktionieren weiter.
- **Watchdog einschalten.** Fällt die App aus, beendet der Container auch den Gast-Zugang. Der Supervisor startet das Add-on nur neu, wenn auf der Add-on-Seite der Schalter *Watchdog* an ist. Ab Werk ist er aus.
- **Druckordner:** Ab Werk ist der Druckeingang `/share/layerholm` für alle beschreibbar (Modus 777). Das Samba-Add-on und der HA-Share schreiben als fremder Benutzer dort hinein. Mit eingeschaltetem Gast-Zugang kann dann auch sein Prozess im Container dort schreiben. Schalte die Option `printfiles_private` („Druckordner privat“) ein, damit nur die App dort schreibt (Modus 770). Der Preis: Samba und der HA-Share kommen nicht mehr hinein, Druckdateien legst du dann über die App ab. Die Option sperrt den ganzen Druckordner, auch wenn der Gast-Zugang aus ist. Beim Start steht im Protokoll eine Warnung, solange der Benutzer `gateway` dort schreiben kann.
- **Gäste zählen als außen.** Im Add-on kommen alle Gäste scheinbar von einer Adresse im Docker-Netz. Der Gast-Zugang behandelt darum jeden Gast als von außen: HTTPS-Pflicht und die strengeren Regeln gelten für alle. Netze, die als innen zählen, lassen sich im Add-on nicht eintragen.
- **Kein Virenscanner im Add-on.** Das Add-on startet kein clamd und setzt `GATEWAY_CLAMD` nicht. Der Gast-Zugang scannt Uploads nicht sofort, die App prüft jede Datei danach selbst. Die Strenge für clamd (`GATEWAY_CLAMD_STRICT`) greift im Add-on darum nie.
- **Sicherung:** Die Datenbank des Gast-Zugangs steht per `backup_exclude` nicht in der Add-on-Sicherung. Vor dem Sichern legt `backup_pre` eine Kopie der App-Datenbank an (`ha-backup.db`, nur für die App lesbar), der Gast-Zugang kann sie nicht lesen. Hast du aus dem Paket installiert, enthält die Sicherung auch das Abbild des Add-ons. Nach dem Wiederherstellen baut die App den Gast-Zugang aus ihren eigenen Daten neu auf.
- **Stand:** An einer echten Installation mit echten Gästen nicht geprüft. Probiere es mit eigenen Testgästen aus.

### HTTPS-Proxy für die Gäste

Ohne HTTPS-Proxy kommt kein Gast herein. Der Gast-Zugang macht selbst kein HTTPS. Du brauchst einen Proxy mit einem Zertifikat, zum Beispiel das Add-on *Nginx Proxy Manager*, und einen Namen, der auf deinen Anschluss zeigt. Am Router gibst du nur Port 443 auf den Proxy frei, nie 3100.

1. Schalte beim Add-on Layerholm die Option `guest_gateway` ein und starte es.
2. Lege im Proxy einen Host für deine Gäste an, mit Zertifikat und erzwungenem HTTPS. Ziel:
   - **Proxy läuft als Add-on:** Schema `http`, Port `3100`, als Rechner der *Hostname* des Add-ons Layerholm (steht auf seiner Infoseite). Port 3100 musst du dafür im Netzwerk-Reiter nicht freigeben.
   - **Proxy läuft auf einem anderen Gerät:** Gib im Netzwerk-Reiter den Port 3100 frei und trag als Ziel die IP von Home Assistant ein.
3. Öffne im Browser einmal `https://<dein Name>/guest`.
4. Öffne beim Add-on Layerholm das *Protokoll*. Dort steht: „Eine Anfrage mit Proxy-Kopfzeile kommt von …“. Die Adresse darin ist dein Proxy. Bei einem Add-on beginnt sie meist mit `172.30.33.`, bei einem anderen Gerät ist es dessen IP im Heimnetz.
5. Trag genau diese Adresse auf der Konfigurationsseite bei `guest_proxy` ein und starte das Add-on neu. Im Protokoll steht dann „Gast-Zugang: HTTPS-Proxy eingetragen“.
6. Trag in Layerholm unter *Mehr › Gäste* die Adresse mit `https://` ein, schalte *Zugang von außen* ein und tippe auf *Speichern*.

Trag nur die Adresse deines Proxys ein. Wer unter einer eingetragenen Adresse beim Gast-Zugang ankommt, darf ihm sagen, von wo er kommt und ob seine Verbindung verschlüsselt ist. Netze und Namen nimmt die Option darum nicht an, und `172.30.32.1` auch nicht: Unter dieser Adresse können Verbindungen vieler Geräte ankommen. Steht im Protokoll `172.30.32.1`, leite den Proxy an den Hostnamen des Add-ons weiter.

Ein Add-on bekommt nach einem Neustart manchmal eine neue Adresse. Kommen Gäste dann nicht mehr herein, steht die neue im Protokoll. Trag sie ein. Geprüft an einem echten Home Assistant mit nachgestellten Proxy-Anfragen: Ein Gast mit eingetragener Adresse kommt herein, gefälschte Angaben werden abgewiesen. Mit einem echten Proxy-Add-on ist der Weg noch nicht geprüft.

## HTTPS (Option `https`)

Layerholm kann zusätzlich über HTTPS auf Port 8443 antworten. Schalte dafür auf der Konfigurationsseite die Option `https` ein und gib im Netzwerk-Reiter den Port 8443 frei. Das Zertifikat liest das Add-on aus dem Ordner `ssl`. Die Dateinamen stehen in `certfile` (ab Werk `fullchain.pem`) und `keyfile` (ab Werk `privkey.pem`). Ein erneuertes Zertifikat lädt die App alle zwölf Stunden neu.

Die Option ist fürs Heimnetz. Gib Port 3000 und 8443 nie ins Internet frei. Im Add-on kommen Anfragen oft scheinbar aus dem Heimnetz, deshalb erkennt die App nicht sicher, dass sie von außen kommen. Von unterwegs erreichst du die App nur per VPN, Gäste kommen über den Gast-Zugang.

## Sensoren in Home Assistant

Schalte in Layerholm unter *Einstellungen › Funktionen* „Home Assistant“ ein. Wähle dann unter *Einstellungen › Home Assistant* den Weg:

- **Über MQTT (empfohlen):** MQTT-Broker (Mosquitto-Add-on, Adresse `core-mosquitto` oder die IP von Home Assistant), Benutzer und Passwort eintragen.
- **Direkt (HA-Token):** ohne Broker. Im Add-on lässt du Adresse und Token leer, es hat den Zugang schon.

## Lizenz

Layerholm ist Open Source unter der AGPL-3.0. Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten. Verkaufen ist erlaubt, unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht. Verbindlich sind die Dateien `LICENSE` und `NOTICE`. Ohne Gewähr. 3D-Drucker nie unbeaufsichtigt laufen lassen.

## Daten übernehmen / umziehen

Von einer anderen Layerholm-Installation (Test unter Windows, Docker, Proxmox …): dort unter
*Einstellungen › Datensicherung & Export › Umziehen* das **Umzugspaket herunterladen**. Hier beim ersten Öffnen kein Konto anlegen,
sondern **📦 Daten einspielen** wählen. Danach mit dem bisherigen Konto anmelden. Umgekehrt genauso.
