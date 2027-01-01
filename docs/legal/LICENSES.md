# Lizenz-Inventar: Fremdbibliotheken und mitgelieferte Programme

Was hier steht: die Liste aller fremden Bibliotheken und Programme, die Layerholm einbettet, mitliefert oder bei der Installation nachlädt. Was woanders steht: Marken und Datenquellen in [THIRD-PARTY.md](THIRD-PARTY.md), die eigene Lizenz in [LICENSE](../../LICENSE) und [NOTICE](../../NOTICE).

Stand: 30.12.2026. Die eigene Lizenz von Layerholm ist AGPL-3.0-only mit Zusatzbedingungen nach § 7 (`NOTICE`). Fassungen bis einschließlich v2026.12.29 sind unter MIT erschienen und bleiben es.

**Verträglichkeit:** Apache-2.0 (jsQR, OpenSSL in Node.js) und MIT (Node.js, WinSW, SpoolmanDB) lassen sich mit der AGPL-3.0 verbinden. Die GPL-Pakete im Docker-Abbild sind eigene Programme neben Layerholm und behalten ihre Lizenz. Das ist eine Einschätzung der Autoren, keine Rechtsberatung.

Wie die Liste entstanden ist: `package.json` hat **keine** Abhängigkeiten (kein `npm install`, kein `node_modules`).
Gesucht wurde im Repository nach Lizenz- und Urheberhinweisen, eingebetteten Bibliotheken (`public/vendor`), Python-Importen
(`ai/`), Installations- und Paketskripten (`install.sh`, `Dockerfile`, `tools/windows`). Einträge mit „nicht geprüft“
beruhen auf allgemeinem Wissen und nicht auf der Lizenzdatei des jeweiligen Pakets.

## 1. Im Repository eingebetteter fremder Code

| Teil | Wo | Version | Lizenz | Lizenztext im Repo |
|---|---|---|---|---|
| [jsQR](https://github.com/cozmo/jsQR) (QR-Code aus Foto lesen) | `layerholm/public/vendor/jsQR.js`, unverändert | 1.4.0 (gebündelte webpack-Fassung ohne Versionsangabe in der Datei; Vergleich mit `jsqr@1.4.0` ergab Byte-Gleichheit) | Apache-2.0, Copyright die jsQR-Autoren (das Repository enthält keine NOTICE-Datei) | `layerholm/public/vendor/LICENSE-jsQR.txt` |

Sonst nichts: Der Rest des Codes ist für Layerholm geschrieben (mit Unterstützung von KI). PDF-Erzeugung, ZIP, QR-Codes,
3MF/STL-Lesen, MQTT, FTPS und die E-Rechnung (XRechnung, ZUGFeRD) sind eigener Code ohne fremde Bibliothek.

## 2. Mitgelieferte Programme (nur im Windows-Installer)

`tools/windows/build.ps1` legt beim Bauen der Datei `Layerholm-Setup.exe` die Lizenztexte in `LICENSES-WINDOWS.txt`
neben das Programm. Der Installer wird nicht im Repository gespeichert (`.gitignore`).

| Programm | Wofür | Lizenz |
|---|---|---|
| Node.js (`node.exe`, offizielles Archiv von nodejs.org) | Laufzeit | MIT (der Node-Lizenztext enthält zusätzlich Lizenzen mitgelieferter Bestandteile; die Datei `LICENSE` aus dem Archiv wird mit kopiert) |
| [WinSW](https://github.com/winsw/winsw) 2.12 (`layerholm-service.exe`, für den Gast-Zugang `layerholm-gateway-service.exe`) | macht aus Node einen Windows-Dienst | MIT |
| Inno Setup | nur zum Bauen des Installers, wird nicht mitgeliefert | eigene Lizenz von Inno Setup, nicht geprüft |

## 3. Bei der Installation aus Paketquellen nachgeladen

`install.sh` (Debian/Ubuntu/Raspberry Pi OS) und das Dockerfile (Docker, Home-Assistant-Add-on, Basis `node:24-alpine`) installieren
diese Pakete über die Paketverwaltung des Systems. Bei `install.sh` und beim selbst gebauten Abbild verteilen die Autoren von Layerholm sie nicht.
Die Lizenzen sind „nicht geprüft“ und gelten je nach Distribution.

Nicht jedes Paket kommt auf beiden Wegen: `ffmpeg` installiert nur das Dockerfile. `install.sh` holt außerdem die Hilfsprogramme `curl`, `ca-certificates`
und, für den Update-Helfer, `openssh-client`. `https-setup.sh` holt bei Bedarf `curl` und `cron`. Die Lizenzen dieser Hilfsprogramme erfasst diese Liste nicht.

**Das fertige Docker-Abbild verteilt diese Pakete mit.** Der Workflow `.github/workflows/docker-image.yml` baut bei einem Release-Tag (`v*`)
das Abbild und schiebt es nach `ghcr.io/layerholm/layerholm`; die README empfiehlt es als Weg 1. Im Abbild liegen `samba-client`, `ffmpeg`,
`clamav`, `python3`, `tesseract-ocr`, die Schrift DejaVu sowie `wget`, `su-exec` und `tzdata` aus den Paketquellen von Alpine Linux. Dafür gelten die Lizenzpflichten der Verteiler (bei GPL-Teilen
das Angebot des Quellcodes). Der Workflow ist noch nie gelaufen; bis zum ersten Release-Tag ist nichts veröffentlicht.
Der Bau legt die Liste aller per `apk` installierten Pakete mit Version, Lizenz und Quellordner in `aports` ins Abbild (`/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`, erzeugt von `layerholm/docker-licenses.sh`).
Das Skript bricht den Bau ab, wenn die Liste nicht zu `apk list --installed` passt. Das schriftliche Quellcode-Angebot steht in dieser Datei und in `THIRD-PARTY.md` (liegt ebenfalls im Abbild).

| Paket | Wofür | Lizenz (nicht geprüft) | Pflicht? |
|---|---|---|---|
| Node.js (Linux: Paket von NodeSource oder Distribution; Docker: Basisabbild) | Laufzeit | MIT | ja |
| Python 3 | Bestellmails einlesen (`ai/`, nur Standardbibliothek) | PSF-Lizenz | nur für Bestellmails |
| smbclient / samba | Sicherung aufs NAS, Freigabe | GPL-3.0 | optional |
| ffmpeg | Kamerabild der Bambu-Drucker, Zeitraffer-Videos | LGPL-2.1+ oder GPL-2+, je nach Build | optional |
| ClamAV (`install.sh`: auch `clamav-freshclam` und `clamav-daemon`) | Virenscan für Gast-Uploads | GPL-2.0 | optional |
| Tesseract OCR (`deu`) | Texterkennung bei Belegfotos | Apache-2.0 | optional |
| DejaVu-Schriften | Schrift in PDF-Rechnungen (wird in das PDF eingebettet) | Bitstream Vera / Arev, frei, Einbetten erlaubt | optional; Windows nimmt Arial |
| Caddy | Webserver mit HTTPS vor der App | Apache-2.0 | optional (`WITH_PROXY=1`) |
| wget (Docker-Abbild: Healthcheck) | Gesundheitsprüfung des Containers | GPL-3.0 oder später (Alpine) | nur im Abbild |
| su-exec (Docker-Abbild) | Start ohne root (`docker-entrypoint.sh`) | MIT | nur im Abbild |
| tzdata (Docker-Abbild) | Zeitzonen | gemeinfrei | nur im Abbild |
| avahi-daemon | Name `<Name>.local` im Heimnetz | LGPL-2.1+ | optional |

### Vor der ersten Veröffentlichung des Abbilds zu erledigen

Stand 23.12.2026: Die Punkte 1 bis 5 sind entschieden oder erledigt. Offen ist die Beschreibung auf ghcr.io (Punkt 2, nach dem ersten Push).

1. **Lizenzliste der Pakete:** erledigt. Das Abbild trägt die Lizenzliste (`THIRD-PARTY-IMAGE.md`), die Tabelle oben bleibt eine Übersicht „nicht geprüft“ und ersetzt sie nicht. Das Basisabbild `node:24-alpine` (Node.js, npm, Yarn) steht in dieser Datei in einem eigenen Abschnitt.
2. **Quellcode-Angebot** für die GPL-Teile (`samba-client`, `clamav`, `ffmpeg`, `wget`, BusyBox): erledigt. Verweis auf `aports` mit der genauen Fassung und schriftliches Angebot stehen im Abbild und in `THIRD-PARTY.md`. Offen: derselbe Text in der Beschreibung des Pakets auf ghcr.io (von Hand, nach dem ersten Push).
3. **Lizenztexte ins Abbild legen:** erledigt für `LICENSE`, `NOTICE`, `THIRD-PARTY.md` und `THIRD-PARTY-IMAGE.md`. `LICENSES.md` selbst liegt nicht im Abbild; die Datei im Abbild verweist darauf. Die Volltexte von GPL 2.0, GPL 3.0, LGPL 2.1 und LGPL 3.0 liegen im Abbild unter `/usr/share/doc/layerholm/licenses/` (Quelle im Projekt: `layerholm/licenses/`).
4. **Label:** erledigt. `org.opencontainers.image.licenses` steht in Dockerfile und Workflow auf `AGPL-3.0-only AND LicenseRef-THIRD-PARTY-IMAGE.md` (gültiger SPDX-Ausdruck): AGPL-3.0 für Layerholm, der Verweis für die Pakete im Abbild. Eine Aufzählung aller Paketlizenzen steht nicht im Label, weil sie erst beim Bau feststeht.
5. **Verteilen:** Entscheidung des Inhabers vom 23.12.2026: Das Abbild mit den GPL-Paketen erscheint zur Beta und wird mit Lizenzliste und Quellcode-Angebot verteilt. Eine Rechtsberatung hat nicht stattgefunden. Die Dateien im Abbild sind eine Auskunft, keine Rechtsberatung.
6. README und Handbuch nennen das Abbild als fertigen Weg. Fällt die Veröffentlichung doch weg, müssen auch Workflow und Verweise weg.

### Waage (ESPHome)

Die Firmware der Waage (`scale/`) baust du selbst mit ESPHome. Layerholm liefert sie nicht als fertige Datei aus. ESPHome (Python-Teil MIT, C++-Laufzeit der Firmware GPL-3.0, nicht geprüft) und das Image `ghcr.io/esphome/esphome` (`scale/BUILD.md`) gehören nicht zu Layerholm. Gibst du eine selbst gebaute Firmware weiter, gelten die Pflichten aus der GPL-3.0 für ihre ESPHome-Teile (Quellcode anbieten). Im Label des Abbilds steht `AGPL-3.0-only` nur für den Layerholm-Code (Punkt 4 oben).

## 4. Nur für die Entwicklung (nicht im Paket, nicht im Repository)

| Werkzeug | Wofür | Lizenz (nicht geprüft) |
|---|---|---|
| TypeScript (`tsc`) | Typprüfung über JSDoc (`tools/type-check.mjs`), liegt lokal außerhalb des Repositories | Apache-2.0 |
| Node-Testläufer (`node:test`) | Tests | Teil von Node.js, MIT |

## 5. Daten, die zur Laufzeit geladen werden

Nicht mit dem Programm verteilt, siehe [THIRD-PARTY.md](THIRD-PARTY.md): SpoolmanDB (MIT), Bambu-Lab-Meldetexte (HMS),
Herstellerfarbtabellen, Shopseiten für die Preisprüfung (nur wenn der Nutzer sie einrichtet).

Auch in THIRD-PARTY.md aufgeführt (Stand 08.12.2026):

| Quelle | Wofür | Lizenz |
|---|---|---|
| TigerTag-Datenbank (`raw.githubusercontent.com/TigerTag-Project/TigerTag-RFID-Guide`, `lib/labels/spooltags.js`) | Material- und Herstellerlisten, um RFID-Spulentags zu lesen; wird in `tigertag-db.json` zwischengespeichert | Datenbank CC0-1.0 (Vermerk im Kopf von `lib/labels/spooltags.js`); die Spezifikation des Tag-Formats steht unter CC-BY-4.0 |
| DuckDuckGo-HTML-Suche (`lib/inventory/shop-search.js`) und Link `duckduckgo.com` (`public/maintenance.js`) | Shop-Suche bei der Preisprüfung, Suche nach einer Wartungsanleitung | Dienst, kein verteilter Inhalt; Nutzungsbedingungen des Anbieters gelten |
| Shelly Cloud (`lib/power/shelly-cloud.js`), ntfy, Telegram-Bot-API, OpenAI-kompatible Schnittstellen, Anthropic, Ollama (lokal) | alte Stromdaten, Benachrichtigungen und KI (nur wenn der Nutzer sie einrichtet) | Dienste, kein verteilter Inhalt |
| GitHub (Update-Prüfung, „Fehler melden“) | neue Version prüfen (ab Werk an, abschaltbar), Issue-Seite öffnen | Dienst, kein verteilter Inhalt |

**Schriften in den PDF-Anleitungen:** Segoe UI und Consolas vom Windows-Rechner, auf dem `tools/build-booklets.mjs` läuft; sie sind in die PDFs
eingebettet (Einbetten in Dokumente erlaubt laut Microsoft-Schriften-FAQ). Die Schriftdateien liegen nicht im Repository.

## 6. Testdaten im Repository

`tests/data/tls/*.pem`: **selbst erzeugte Test-Zertifikate und -Schlüssel** (Name „schein-mailserver-nur-fuer-tests“), nur für die
automatischen Tests, ohne Bezug zu einem echten Gerät. `tests/data/zf/`: Beispielrechnungen mit erfundenen Namen („Muster 3D“, „Max Müller“) und der
bekannten Beispiel-IBAN DE89 3704 0044 0532 0130 00, nach Stichprobe ohne echte Kundendaten.

## Pflegehinweis

Kommt eine Bibliothek in `public/vendor` oder ein neues Paket in `install.sh`/`Dockerfile` dazu: Eintrag hier ergänzen, Lizenztext neben
die Datei legen (wie `LICENSE-jsQR.txt`), und den Haftungshinweis in [THIRD-PARTY.md](THIRD-PARTY.md) abgleichen.
