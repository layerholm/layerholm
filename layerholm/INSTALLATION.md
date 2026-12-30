# Layerholm – Installation

Was hier steht: wie du Layerholm installierst, aktualisierst, auf die vorige Fassung zurückgehst, sicherst, umziehst und wieder entfernst. Was woanders steht: die Bedienung im Handbuch (Hefte unter `booklets/` und in der Hilfe der App; „Einrichtung“ ist Kapitel 2; Systemanforderungen in Kapitel 1), die Technik für Betreiber in [OPERATION.md](OPERATION.md), alte Namen in [LEGACY-NAMES.md](LEGACY-NAMES.md).

Such dir deinen Weg aus der Tabelle und lies nur seinen Abschnitt. Danach folgt, was für alle gilt.

## Welcher Weg passt zu mir?

| Weg | Aufwand | Du brauchst |
|---|---|---|
| [Windows](#windows) | klein: eine Datei doppelklicken | einen PC mit Windows 11, der läuft, solange du die App nutzt |
| [Proxmox und Linux](#proxmox-und-linux) | mittel: ein paar Befehle eintippen | einen Proxmox-Server oder ein Debian |
| [Docker und NAS](#docker-und-nas) | mittel: eine Datei als Projekt starten | ein NAS (Netzwerkspeicher) oder einen Rechner mit Docker |
| [Home Assistant](#home-assistant) | klein: eine App (früher Add-on) installieren | ein Home Assistant OS (oder eine Installation mit App-Store) |
| [Raspberry Pi](#raspberry-pi) | mittel | einen Raspberry Pi mit 64-Bit-System |

Die Dateien zum Herunterladen stehen unter <https://github.com/layerholm/layerholm/releases/latest>.

Zwei Wörter, die überall vorkommen: Ein **Dienst** ist ein Programm, das im Hintergrund läuft und beim Start des Rechners mitstartet. Den **Einrichtungscode** (Form `XXXX-XXXX-XXXX`) braucht nur das erste Konto.

## Windows

Docker oder einen Container (abgeschotteter Mini-Rechner) brauchst du hier nicht.

### Installieren (Windows)

1. Lade `Layerholm-Setup.exe` von <https://github.com/layerholm/layerholm/releases/latest> herunter.
2. Starte die Datei mit einem Doppelklick.

   Meldet Windows „Der Computer wurde durch Windows geschützt“, klick auf **Weitere Informationen** und dann auf **Trotzdem ausführen**.
3. Nimm die Vereinbarung an und klick dich durch das Setup. Du kannst die Vorschläge lassen.

   Auf der Seite **HTTPS** brauchen die meisten nichts ([HTTPS](#https-welcher-weg-wie)).
4. Schreib dir den Einrichtungscode von der letzten Seite ab.

Danach läuft Layerholm als Dienst, das Programm liegt in `C:\Program Files\Layerholm`, deine Daten in `C:\ProgramData\Layerholm`. Node.js, die Grundlage der App, bringt das Setup mit.

### Erster Start (Windows)

1. Öffne im Startmenü **Layerholm**.
2. Gib den Einrichtungscode ein.
3. Leg dein Admin-Konto an.

Danach siehst du die Startseite der App. Ob andere Geräte im Heimnetz die App erreichen, stellst du unter *Einstellungen › Konto & Benutzer › Erreichbar* ein.

### Aktualisieren (Windows)

1. Mach in der App unter *Einstellungen › Datensicherung & Export* mit **Jetzt sichern** eine Sicherung.
2. Lade die neue `Layerholm-Setup.exe` herunter und führe sie aus.

Danach läuft die neue Fassung mit deinen Daten. Startet sie nicht, stellt das Setup die alte selbst wieder her und sagt dir das.

Mit dem Update-Helfer geht es auch mit einem Klick in der App (ab Werk aus): [Updates auf Klick unter Windows](OPERATION.md#updates-auf-klick-einspielen-windows-ab-werk-aus).

### Zurück zur vorigen Fassung – Windows

**Meist musst du nichts tun.** Willst du trotzdem zurück:

1. Beende vorher den Testmodus, falls du gerade das Verkaufen testest (Handbuch, Kapitel 16). Ältere Versionen zeigen Testrechnungen sonst wie echte. Der Rückweg löscht die Testdaten selbst.
2. Öffne im Startmenü **Layerholm Vorige Fassung wiederherstellen** und bestätige die Frage von Windows mit **Ja**.
3. Lies, was das Fenster anzeigt. Fragt es, ob du auf die andere Fassung wechseln willst, tippe `j`.
4. **Warnt es, dass Daten von nach dem Update verloren gehen, und verlangt `JA`, tippe das nur, wenn du sicher bist.** Das passiert bei Fassungen von vor dem 15.12.2026 ([Einzelheiten](LEGACY-NAMES.md#rückweg-auf-fassungen-von-vor-dem-15122026)).

Danach läuft wieder die vorige Fassung. Hast du dich erst mit der neuen angemeldet, melde dich neu an. Mehr dazu: [Einzelheiten zum Rückweg](OPERATION.md#einzelheiten-zum-rückweg).

### Entfernen (Windows)

1. Öffne *Einstellungen › Apps › Installierte Apps › Layerholm › Deinstallieren* (die Einstellungen von Windows).

Danach sind Dienste, Firewall-Regeln, Programm und Startmenü-Einträge weg. Auf Windows 11 geprüft.

**Deine Daten bleiben liegen:** `C:\ProgramData\Layerholm` und, falls du den Gast-Zugang (ein Zusatzprogramm für Gäste; der Windows-Dienst heißt noch „Layerholm Gast-Pforte“) eingerichtet hattest, `C:\ProgramData\Layerholm-Gateway` mit den Daten deiner Gäste. Willst du alles löschen, sichere vorher, was du noch brauchst. Lösche dann beide Ordner von Hand. Für den zweiten öffnest du PowerShell (ein Eingabefenster von Windows) als Administrator:

```powershell
Remove-Item -Recurse -Force 'C:\ProgramData\Layerholm-Gateway'
```

Danach sind die Gästedaten endgültig weg.

## Proxmox und Linux

Proxmox ist ein System, das auf einem Server mehrere abgeschottete Mini-Rechner betreibt. Ein solcher Mini-Rechner heißt **Container**. **root** ist der Verwalter unter Linux. Die **Shell** ist das Eingabefenster, in das du Befehle tippst.

### Installieren (Proxmox und Linux)

**Auf Proxmox** (das Skript legt den Container selbst an):

1. Lade `proxmox-install.sh` und `layerholm.tar.gz` von <https://github.com/layerholm/layerholm/releases/latest> herunter.
2. Kopiere beide nach `/root` auf den Proxmox-Rechner. Auf einem Windows-PC öffnest du PowerShell, wechselst in den Ordner mit den Dateien und tippst (`<PROXMOX-IP>` ist die Adresse deines Servers). Fragt das Fenster beim ersten Mal „Are you sure …“, tippe `yes`. Dann tippst du das root-Passwort, beim Tippen erscheint nichts:

   ```
   scp proxmox-install.sh layerholm.tar.gz root@<PROXMOX-IP>:/root/
   ```

3. Öffne in der Proxmox-Oberfläche den Knoten (den Eintrag mit dem Namen deines Servers) und dann **Shell**.
4. Starte das Skript:

   ```bash
   bash proxmox-install.sh
   ```

5. Beantworte die Fragen. **Enter** übernimmt den Vorschlag.

Am Ende stehen die Adresse (zum Beispiel `http://layerholm.local:3000`) und der Einrichtungscode.

**Auf einem vorhandenen Debian:**

1. Kopiere `layerholm.tar.gz` auf den Rechner und wechsle in den Ordner.
2. Entpacke das Paket:

   ```bash
   tar -xzf layerholm.tar.gz
   ```

3. Starte die Installation (als root lässt du `sudo` weg):

   ```bash
   sudo bash layerholm/install.sh
   ```

Am Ende stehen Adresse und Einrichtungscode. Welche Dateien das Skript anlegt, steht in [OPERATION.md](OPERATION.md#was-installsh-auf-dem-rechner-ändert). Den Container von Hand anlegen: [OPERATION.md](OPERATION.md#proxmox-und-linux-von-hand-einrichten).

### Erster Start (Proxmox und Linux)

1. Öffne die Adresse aus der Ausgabe im Browser.
2. Gib den Einrichtungscode ein und leg dein Admin-Konto an.

Danach siehst du die Startseite. Hast du den Code nicht mehr, liest du ihn als root im Container (auf dem Proxmox-Rechner: `pct exec <CT-Nummer> -- cat /var/lib/layerholm/setup-code.txt`):

```bash
cat /var/lib/layerholm/setup-code.txt
```

### Aktualisieren (Proxmox und Linux)

1. Mach in der App unter *Einstellungen › Datensicherung & Export* mit **Jetzt sichern** eine Sicherung. Auf Proxmox sicherst du zusätzlich den Container.
2. Lade das neue `layerholm.tar.gz` von <https://github.com/layerholm/layerholm/releases/latest> herunter.
3. Kopiere es von deinem PC (in PowerShell, im Ordner mit der Datei) nach `/root`. Bei einem vorhandenen Debian kopierst du es in deinen Ordner und machst mit Schritt 6 weiter:

   ```
   scp layerholm.tar.gz root@<PROXMOX-IP>:/root/
   ```

4. Schiebe es in der Proxmox-Shell in den Container (`102` ist hier und unten deine CT-Nummer):

   ```bash
   pct push 102 /root/layerholm.tar.gz /root/layerholm.tar.gz
   ```

5. Geh in den Container:

   ```bash
   pct enter 102
   ```

6. Entpacke das Paket (im Container zuerst `cd /root`):

   ```bash
   tar -xzf layerholm.tar.gz
   ```

7. Starte die Installation:

   ```bash
   bash layerholm/install.sh
   ```

Danach läuft die neue Fassung mit deinen Daten. Startet die neue Fassung nicht, holt das Skript die alte selbst zurück und meldet `FEHLER`.

Updates auf Klick (ab Werk aus): [OPERATION.md](OPERATION.md#updates-auf-klick-einspielen-linuxproxmox-ab-werk-aus).

### Zurück zur vorigen Fassung – Proxmox und Linux

1. Beende vorher den Testmodus, falls du gerade das Verkaufen testest (Handbuch, Kapitel 16). Der Rückweg löscht die Testdaten selbst.
2. Geh in den Ordner mit dem entpackten Paket (im Proxmox-Container `/root`) und tippe als root:

   ```bash
   bash layerholm/install.sh --rollback
   ```

**Ist die vorige Fassung älter als der 15.12.2026**, warnt das Skript, dass Daten von nach dem Update verloren gehen, und ändert noch nichts. Lies dann zuerst [Rückweg auf alte Fassungen](LEGACY-NAMES.md#rückweg-auf-fassungen-von-vor-dem-15122026), dort steht auch die Löschfrist von Hand. Nur wenn du den Verlust in Kauf nimmst, tippst du:

```bash
bash layerholm/install.sh --rollback --yes
```

Danach läuft die vorige Fassung, und das Skript meldet das. Derselbe Befehl noch einmal geht wieder vor. Mehr dazu: [Einzelheiten zum Rückweg](OPERATION.md#einzelheiten-zum-rückweg).

### Entfernen (Proxmox und Linux)

1. Sichere vorher, was du behalten willst ([Datensicherung](#datensicherung)).
2. Entferne das Programm, deine Daten bleiben:

   ```bash
   bash layerholm/install.sh --remove --keep-data
   ```

Danach sind Dienste, Programm, Netzfreigabe und die Caddy-Einstellung weg, die Daten liegen noch da. **Ohne `--keep-data` löscht das Skript auch alle Daten.** Es fragt vorher nach. Was auf dem Rechner zurückbleibt: [OPERATION.md](OPERATION.md#entfernen-unter-linux-und-proxmox-was-wegkommt-und-was-bleibt).

## Docker und NAS

Docker ist ein Programm, das Apps in abgeschotteten Paketen (**Containern**) startet. Die Vorlage für so ein Paket heißt **Abbild**. Die Datei `docker-compose.yml` beschreibt, wie Docker die App startet. Die Befehle tippst du in einem SSH-Fenster (Fernzugang per Eingabefenster) im Ordner mit dieser Datei.

### Installieren (Docker)

1. Lade `layerholm.tar.gz` von <https://github.com/layerholm/layerholm/releases/latest> herunter, entpacke es am PC (unter Windows: Rechtsklick, *Alle extrahieren*) und kopiere den Ordner `layerholm` auf dein NAS oder deinen Rechner.
2. Prüfe, ob im Ordner der Datenordner `data` liegt. Fehlt er, leg ihn an. Hast du schon einen Ordner `daten`, trag in der `docker-compose.yml` `./daten:/data` ein. **Ohne eigenen Datenordner gehen deine Daten beim nächsten Update verloren.**
3. Schalte auf dem NAS den SSH-Zugang ein, melde dich an (`ssh <Benutzer>@<IP-deines-NAS>`) und wechsle mit `cd` in den Ordner `layerholm`. Meldet ein Befehl „permission denied“, setz `sudo` davor. Hol dann das fertige Abbild:

   ```bash
   docker compose pull
   ```

4. Starte den Container:

   ```bash
   docker compose up -d
   ```

Auf Synology geht es auch ohne Eingabefenster: *Container Manager › Projekt › Erstellen*, den Ordner wählen und die vorhandene `docker-compose.yml` verwenden.

Danach läuft die App auf Port 3000. Meldet Docker, dass du keinen Zugriff auf das Abbild hast, baust du es mit `docker compose up -d --build` selbst. Das fertige Abbild ist auf Debian 12 mit Intel/AMD geprüft, ARM und NAS nicht. Hinweise je Gerät stehen als Kommentare in der `docker-compose.yml` und in [OPERATION.md](OPERATION.md#sonderfälle-docker-und-nas).

### Erster Start (Docker)

1. Lies den Einrichtungscode aus dem Protokoll:

   ```bash
   docker logs layerholm
   ```

2. Öffne `http://<IP-deines-NAS>:3000` im Browser.
3. Gib den Code ein und leg dein Admin-Konto an.

Danach siehst du die Startseite. **Gib Port 3000 nie im Router frei.** Docker verdeckt, von wo eine Anfrage kommt, darum erreichst du die App von unterwegs nur per VPN.

### Aktualisieren (Docker)

Beim Update ersetzt Docker das alte Abbild. Darum merkst du dir die bisherige Fassung vorher unter einem zweiten Namen.

1. Mach in der App unter *Einstellungen › Datensicherung & Export* mit **Jetzt sichern** eine Sicherung.
2. **Gib diesen Befehl nur einmal je neuer Fassung ein, vor dem ersten `pull` oder `--build`.** Wiederholst du das Update, lass ihn weg, sonst ist der Weg zurück verloren.

   ```bash
   docker tag ghcr.io/layerholm/layerholm:latest layerholm:vorige
   ```

   **Steht in deiner `docker-compose.yml` noch `image: layerholm:latest`** (frühe Fassungen), heißt dein Abbild `layerholm:latest`, und der Befehl meldet „No such image“. Nimm dann:

   ```bash
   docker tag layerholm:latest layerholm:vorige
   ```

3. Hol das neue Abbild:

   ```bash
   docker compose pull
   ```

4. Starte es:

   ```bash
   docker compose up -d
   ```

Danach läuft die neue Fassung mit deinen Daten. Baust du selbst, entpackst du statt Schritt 3 das neue Paket (den Ordner `data` bzw. `daten` nie ersetzen, die `docker-compose.yml` vergleichen) und startest in Schritt 4 mit `docker compose up -d --build`.

### Zurück zur vorigen Fassung – Docker

Deine Daten von nach dem Update bleiben erhalten. Tipp die Befehle der Reihe nach ab, im Ordner mit der `docker-compose.yml`.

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

   Steht da `Werte: nichts nötig` oder `Werte: zurücksetzen nötig`, mach bei Schritt 4 weiter. Steht da, die vorige Fassung sei älter als der 15.12.2026, hör hier auf und geh zu [Stände vor dem 15.12.2026](LEGACY-NAMES.md#stände-vor-dem-15122026). **Dort gehen Daten von nach dem Update verloren.** Steht da, es liege kein Programm darin, wiederhole Schritt 2.

4. Nur wenn du den Gast-Zugang benutzt (es gibt dann den Ordner `data/gateway`): Stell seine Datenbank auf den Stand der vorigen Fassung. Gäste und Wünsche bleiben.

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" --user 10100 -e GATEWAY_ENABLED=0 -e GATEWAY_DATA_DIR=/data/gateway layerholm node /app/gateway/server.js --names-back-for /previous/gateway
   ```

   Läuft der Gast-Zugang in einem eigenen Container (Dienst `guest-gateway`), nimm stattdessen:

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" --user 10100 -e GATEWAY_DATA_DIR=/data/gateway guest-gateway node /app/gateway/server.js --names-back-for /previous/gateway
   ```

5. Stell die gespeicherten Werte und Dateinamen zurück, auch wenn Schritt 3 `nichts nötig` gemeldet hat:

   ```bash
   docker compose run --rm --no-deps -v "$PWD/vorige-app:/previous:ro" -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --values-back --previous /previous
   ```

6. Setze das Abbild zurück, starte und räum den Ordner `vorige-app` weg. Danach kein weiteres `docker compose run` mit dem neuen Abbild.

   ```bash
   docker tag layerholm:vorige ghcr.io/layerholm/layerholm:latest
   docker compose up -d --no-build --force-recreate
   rm -rf vorige-app
   ```

Danach läuft die vorige Fassung. Beende vor diesem Rückweg den Testmodus, falls du gerade das Verkaufen testest (Handbuch, Kapitel 16): Unter Docker bleiben die Testdaten sonst stehen und sehen in älteren Versionen echt aus. Auf Debian 12 mit Docker geprüft (`docker-compose` 1.29).

### Entfernen (Docker)

1. Sichere vorher, was du behalten willst ([Datensicherung](#datensicherung)).
2. Entferne den Container:

   ```bash
   docker compose down
   ```

Danach ist die App weg. Deine Daten liegen im Ordner `data` und bleiben, bis du ihn selbst löschst.

## Home Assistant

Home Assistant ist eine Zentrale für das Smart Home. Erweiterungen, die darin mitlaufen, heißen seit Version 2026.2 **Apps (früher Add-ons)**. Diese Anleitung sagt weiter „Add-on“. Alle Einzelheiten und Optionen stehen in [`DOCS.md` des Add-ons](https://github.com/layerholm/layerholm/blob/main/homeassistant/layerholm/DOCS.md).

### Installieren (Home Assistant)

1. Öffne *Einstellungen › Apps › App installieren › ⋮ › Repositories* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store › ⋮ › Repositories*).
2. Trag die Adresse `https://github.com/layerholm/layerholm` ein.
3. Such **Layerholm** und tippe auf **Installieren**.

Danach steht das Add-on in deiner Liste. Dieser Weg lief in einer Test-VM mit Intel/AMD, auf ARM ist er ungeprüft. Ohne die Repository-Adresse kopierst du das Paket `layerholm-ha-addon.tar.gz` über Samba ein ([Schritte in `DOCS.md`](https://github.com/layerholm/layerholm/blob/main/homeassistant/layerholm/DOCS.md#installieren)).

### Erster Start (Home Assistant)

1. Starte das Add-on.
2. Lies den Einrichtungscode im Reiter **Protokoll**.
3. Tippe auf **Web-Oberfläche öffnen**, gib den Code ein und leg dein Admin-Konto an.

Danach siehst du die Startseite. Schalte auf der Add-on-Seite den **Watchdog** ein, dann startet Home Assistant das Add-on nach einem Ausfall neu.

### Aktualisieren (Home Assistant)

1. Mach unter *Einstellungen › System › Sicherungen › Sicherung erstellen › Teilsicherung › Layerholm* eine Sicherung. **Sie ist dein einziger Weg zurück.**
2. Tippe auf der Add-on-Seite auf **Aktualisieren**. Beim Paketweg kopierst du zuerst die neuen Dateien ([`DOCS.md`](https://github.com/layerholm/layerholm/blob/main/homeassistant/layerholm/DOCS.md#update)).

Danach läuft die neue Fassung mit deinen Daten.

### Zurück zur vorigen Fassung – Home Assistant

1. Öffne *Einstellungen › System › Sicherungen* und wähle die Sicherung von vor dem Update.
2. Stell darin **Layerholm** wieder her.

Danach laufen die alte Fassung und der alte Datenstand. **Was du seit der Sicherung geändert hast, ist weg.** Auch die eigenen Sicherungen der App (Nachtpakete, „Stand vorher“) sind dann weg, ältere Stände liegen nur noch auf dem NAS. Die Testdaten aus dem Verkaufs-Testmodus löscht dieser Weg nicht.

### Entfernen (Home Assistant)

1. Mach vorher eine Sicherung, sonst sind deine Daten weg.
2. Deinstalliere das Add-on auf seiner Seite.

Danach ist die App weg.

## Raspberry Pi

Ein kleiner Rechner auf einer einzigen Platine. **Raspberry Pi:** Nicht an echtem Gerät geprüft.

### Installieren (Raspberry Pi)

1. Schreib mit dem Raspberry Pi Imager **Raspberry Pi OS 64 Bit** auf die Speicherkarte (Rechnername `layerholm`, SSH an).
2. Kopiere `layerholm.tar.gz` auf den Pi und melde dich per SSH an.
3. Entpacke das Paket:

   ```bash
   tar -xzf layerholm.tar.gz
   ```

4. Starte die Installation:

   ```bash
   sudo bash layerholm/install.sh
   ```

Am Ende stehen Adresse und Einrichtungscode. Du kannst stattdessen auch [Docker](#docker-und-nas) nehmen.

### Erster Start (Raspberry Pi)

1. Öffne die Adresse aus der Ausgabe, zum Beispiel `http://layerholm.local:3000`.
2. Gib den Einrichtungscode ein und leg dein Admin-Konto an. Du liest den Code auch so:

   ```bash
   sudo cat /var/lib/layerholm/setup-code.txt
   ```

Danach siehst du die Startseite.

### Aktualisieren (Raspberry Pi)

1. Mach in der App eine Sicherung (*Einstellungen › Datensicherung & Export*, **Jetzt sichern**).
2. Kopiere das neue Paket auf den Pi, entpacke es und führe `sudo bash layerholm/install.sh` wieder aus.

Danach läuft die neue Fassung mit deinen Daten.

### Zurück zur vorigen Fassung – Raspberry Pi

1. Führe im Ordner mit dem Paket `sudo bash layerholm/install.sh --rollback` aus.

Es gilt dasselbe wie [unter Linux](#zurück-zur-vorigen-fassung--proxmox-und-linux), auch die Warnung vor Datenverlust.

### Entfernen (Raspberry Pi)

1. Führe `sudo bash layerholm/install.sh --remove --keep-data` aus.

Danach ist das Programm weg, deine Daten bleiben. **Ohne `--keep-data` löscht das Skript auch die Daten.**

## Auf dem Handy öffnen

1. Öffne im WLAN zu Hause die Adresse der App im Browser.
2. Füge die Seite zum Startbildschirm hinzu (Android: Menü ⋮, iPhone: Teilen-Symbol).

Danach startet Layerholm wie eine App. Nach einem Update schließt du sie auf dem Handy ganz und öffnest sie neu.

**Von unterwegs** nimmst du ein VPN (verschlüsselte Verbindung in dein Heimnetz), zum Beispiel WireGuard auf der FritzBox: *Internet → Freigaben → VPN (WireGuard) → Verbindung hinzufügen → Vereinfachte Einrichtung → Einzelnes Gerät verbinden*. Scanne den QR-Code mit der App **WireGuard**. Hat dein Anschluss **DS-Lite** (*Internet → Online-Monitor*), klappt das meist nicht, dann ist Tailscale einfacher. **Gib die App nie per Portfreigabe ins Internet frei.**

## Datensicherung

Die App sichert jede Nacht von selbst. Unter *Einstellungen › Datensicherung & Export* lädst du Sicherungen herunter und spielst sie zurück. Lade ab und zu eine auf ein anderes Gerät, oder richte dort die NAS-Kopie ein: Eine Sicherung auf derselben Platte hilft nicht, wenn die Platte stirbt. Auf Proxmox sicherst du zusätzlich den Container.

**Verschlüsseln** kannst du die Sicherungen dort mit einem Passwort.

- **Passwort und Wiederherstellungscode weg = Sicherung weg.** Bewahre beides getrennt von Layerholm auf.
- **Was schon da ist, bleibt offen:** Pakete und `before-…`-Dateien (früher `vorher-…`) von vor dem Einschalten bleiben unverschlüsselt liegen, im Ordner `backups` des Datenordners (Linux `/var/lib/layerholm/backups`, Windows `C:\ProgramData\Layerholm\backups`, Docker `data/backups`) und auf dem NAS-Ziel. Lösche sie dort selbst.
- Das Belegarchiv bleibt lesbar, auch bei eingeschalteter Verschlüsselung.

Was die Sicherung enthält und was beim Zurückspielen bleibt, steht im Handbuch.

## Umziehen

1. Alte App: *Einstellungen › Datensicherung & Export*, Abschnitt **Umziehen**, **Umzugspaket herunterladen**. Ist die Verschlüsselung an, brauchst du beim Einspielen ihr Passwort oder den Wiederherstellungscode.
2. Installiere Layerholm auf dem neuen Rechner.
3. Neue App: Gib den Einrichtungscode ein, tippe auf **Daten einspielen** und wähle das Paket. Gibt es schon ein Konto, spielst du es im selben Abschnitt mit **Umzugspaket einspielen** ein.

Danach meldest du dich mit deinem bisherigen Konto an. Im Paket stecken Datenbank, Konten, Einstellungen, Modelle, Druckarchiv, Warteschlange, Fotos, Belege, Wunschdateien und deine Grafiken. **Nicht dabei sind** eigene Etiketten-Clips, Zeitraffer und die Dateien im Druckordner, kopier sie selbst. **Papierkorb und Änderungsprotokoll ziehen nicht mit um.** Das Paket enthält auch Zugangsdaten, bewahre es gut auf.

Hat die neue Installation schon Konten, bleiben dort Konten, Passwörter, API-Schlüssel, Rechnungen, Zahlungen, Mahnungen, Gäste des Gast-Zugangs und Zugangsdaten.

## HTTPS: welcher Weg wie

HTTPS ist die verschlüsselte Verbindung, ein **Zertifikat** ist der Ausweis dafür. Zu Hause im WLAN geht die App auch ohne. Du brauchst HTTPS für NFC (Aufkleber lesen) in der App, für die Installation als Web-App am Handy und für Gäste.

| Weg | So geht HTTPS |
|---|---|
| Windows | im Setup auf der Seite „HTTPS“ oder später in der App unter *Einstellungen › Konto & Benutzer › HTTPS* eigene Zertifikat-Dateien wählen ([Einzelheiten](OPERATION.md#sonderfälle-windows)) |
| Proxmox, Linux, Raspberry Pi | `WITH_PROXY=1 bash layerholm/install.sh`, danach `bash layerholm/https-setup.sh` ([Einzelheiten](OPERATION.md#netzwerk-adresse-und-https)) |
| Docker | eigenen Reverse-Proxy (Programm, das Anfragen weiterreicht) davorsetzen oder das Beispiel mit Caddy: `docker compose -f docker-compose.yml -f docker-compose.https.yml up -d` (vorher `Caddyfile.example` als `Caddyfile` kopieren) |
| Home Assistant | Option `https` des Add-ons, Zertifikat im Ordner `ssl` |

Beim Docker-Beispiel trägst du in der App unter *Einstellungen › Konto & Benutzer › Zugriff von außen* die Adresse `172.28.0.2` als Reverse-Proxy ein. Änderst du die Adresse der App, bleibt die alte mit ihrem bisherigen Zertifikat erreichbar, bis es abläuft. **Gib auch mit HTTPS keinen Port im Router frei.** Gäste von außen kommen über den [Gast-Zugang](OPERATION.md#gast-zugang-optional-ab-werk-aus).

## Hilfe bei Problemen

| Problem | Das hilft |
|---|---|
| Die Seite lädt nicht | Nimm die Adresse mit `:3000`. Prüfe, ob der Rechner läuft und im selben WLAN ist. |
| Der Name `layerholm.local` geht nicht | Nimm die IP-Adresse des Rechners. |
| Einrichtungscode fehlt | Siehe „Erster Start“ deines Wegs. |
| Passwort vergessen | [OPERATION.md](OPERATION.md#konten-und-einrichtungscode) |
| Das Update startet nicht | Siehe „Zurück zur vorigen Fassung“ deines Wegs. |
| Datenbank beschädigt, die App startet leer | **Leg kein neues Konto an.** Tippe auf **Daten einspielen** und wähle die neueste Datei aus `backups/`. Die alte Datei liegt als `layerholm.corrupt-<Zeit>.db` daneben. |
| Die Platte ist voll | *Einstellungen › Speicherplatz* zeigt, was Platz braucht, und räumt nach Auswahl auf. |
| Etwas anderes | *Mehr › Status & Updates* zeigt gelbe und rote Hinweise. Unter Linux hilft `journalctl -u layerholm -n 100`. |

## Wohin der Rest gehört

- Bedienung der App: Handbuch (Hefte unter `booklets/`, Hilfe in der App)
- Betrieb, Schalter, Netzwerk, Gast-Zugang, Rückweg im Einzelnen: [OPERATION.md](OPERATION.md)
- Namen und Rückwege von vor der Beta: [LEGACY-NAMES.md](LEGACY-NAMES.md)
- Gast-Zugang ins Internet: [`gateway/HTTPS-GUIDE.md`](gateway/HTTPS-GUIDE.md)
- Sicherheit: [SECURITY.md](https://github.com/layerholm/layerholm/blob/main/SECURITY.md)
- Für Entwickler: [CONTRIBUTING.md](https://github.com/layerholm/layerholm/blob/main/CONTRIBUTING.md) und `docs/` im Projekt

## 6. Update einspielen

Die Schritte stehen jetzt je Weg unter „Aktualisieren“: [Windows](#aktualisieren-windows), [Proxmox und Linux](#aktualisieren-proxmox-und-linux), [Docker](#aktualisieren-docker), [Home Assistant](#aktualisieren-home-assistant), [Raspberry Pi](#aktualisieren-raspberry-pi).
