# Fremde Inhalte, Marken und Datenquellen

Was hier steht: fremde Inhalte, Marken und Datenquellen von Layerholm. Was woanders steht: die vollständige Liste der Fremdbibliotheken in `LICENSES.md` (im Projekt unter [`docs/legal/`](https://github.com/layerholm/layerholm/tree/main/docs/legal)), die eigene Lizenz in `LICENSE` und `NOTICE`.

Der Code von Layerholm ist eigens für Layerholm geschrieben, mit Unterstützung von KI (Claude von Anthropic), und
läuft mit Node.js ohne zusätzliche Pakete. **Einziger fremder Code im Programm:** der QR-Leser für Fotos (`public/vendor/jsQR.js`, siehe
unten). Das Windows-Paket enthält zusätzlich Node.js und WinSW. Einige Daten lädt die App zur Laufzeit von den jeweiligen Anbietern;
sie werden nicht mit dem Programm verteilt.

## Fremde Programmteile

| Teil | Wofür | Lizenz |
|---|---|---|
| [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (`public/vendor/jsQR.js`, unverändert; die Datei selbst trägt keine Versionsangabe, ein Vergleich mit der Veröffentlichung `jsqr@1.4.0` ergab Byte-Gleichheit) | QR-Codes aus einem Kamerafoto lesen (Scan-Knopf), wenn der Browser das nicht selbst kann | Apache License 2.0, Copyright die jsQR-Autoren. Der Lizenztext liegt bei: `public/vendor/LICENSE-jsQR.txt` (auch https://www.apache.org/licenses/LICENSE-2.0) |
| [Node.js](https://nodejs.org) (`node.exe`, nur im Windows-Paket `Layerholm-Setup.exe`) | Laufzeit der App | MIT; die Lizenzdatei aus dem Node-Archiv liegt dem Setup bei (`LICENSES-WINDOWS.txt`) |
| [WinSW](https://github.com/winsw/winsw) 2.12 (`layerholm-service.exe` und `layerholm-gateway-service.exe`, nur im Windows-Paket) | macht aus Node einen Windows-Dienst | MIT; Lizenztext in `LICENSES-WINDOWS.txt` |

## Datenquellen (zur Laufzeit geladen)

| Quelle | Wofür | Lizenz / Rechte |
|---|---|---|
| [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) (`filaments.json`) | Vorschläge für Hersteller, Material, Farbe, Gewicht, Leerspule | MIT License, Copyright (c) 2024 Donkie |
| [TigerTag-Datenbank](https://github.com/TigerTag-Project/TigerTag-RFID-Guide) (`database/*.json`, `layerholm/lib/labels/spooltags.js`, nur wenn Spulen-Tags gelesen werden) | Material- und Herstellerlisten, um RFID-Spulentags zu deuten; wird lokal zwischengespeichert | Datenbank unter CC0-1.0 (so vermerkt im Kopf von `spooltags.js`; die Spezifikation des Tag-Formats steht unter CC-BY-4.0, sie wird nur als Vorlage für den eigenen Leser benutzt) |
| Bambu Lab: Texte der Druckermeldungen (HMS) | Fehlermeldungen des Druckers im Klartext | gehören Bambu Lab; nur zur Anzeige beim Nutzer abgerufen |
| Farbtabellen von Filament Unger und SUNLU (PETG), `layerholm/lib/inventory/color-tables.js` | Farbcode (Hex) zu Farbnamen der Hersteller | Farbnamen und Hex-Werte von den öffentlichen Herstellerseiten (Stand 11/2026), nur als Sachangaben übernommen; Namen gehören den Herstellern |
| Shopseiten (Preisprüfung, nur wenn eingerichtet) | Preis und Versand eines vom Nutzer eingetragenen Artikels | Inhalte gehören den Shops. Die Abfrage läuft beim Nutzer selbst; manche Shops erlauben automatische Abfragen in ihren Nutzungsbedingungen nicht. Der Nutzer entscheidet, welche Shops er prüft. |
| DuckDuckGo (HTML-Suche, `lib/inventory/shop-search.js`; Link `duckduckgo.com` zur Suche nach einer Wartungsanleitung, `public/maintenance.js`) | Shop-Suche bei der Preisprüfung, Wartungsanleitung | Dienst, kein verteilter Inhalt; die Nutzungsbedingungen des Anbieters gelten |

## Dienste, die der Nutzer selbst einrichtet

Die App spricht diese Dienste nur an, wenn der Nutzer die Funktion einschaltet und Zugangsdaten einträgt. Es wird kein Inhalt dieser Anbieter mit Layerholm verteilt; deren Bedingungen gelten für das Konto des Nutzers.

| Dienst | Wofür |
|---|---|
| Shelly Cloud (`lib/power/shelly-cloud.js`) | alte Stromdaten übernehmen, für die Zeit vor der eigenen Messung |
| ntfy (`ntfy.sh` oder eigener Server) | Benachrichtigungen aufs Handy |
| Telegram (Bot-API, `api.telegram.org`) | Benachrichtigungen, Gruppe, Druckdatei per Telegram |
| KI-Anbieter: OpenAI-kompatible Schnittstellen, Anthropic (`api.anthropic.com`), lokal Ollama | Bestellmails, Kaufbelege und Etikett-Foto auslesen, Preisprüfung, freie Telegram-Fragen. Persönliche Angaben entfernt die App nur aus Bestellmails und Kaufbelegen (bei Kaufbelegen abschaltbar) |
| GitHub (Projektseite) | Update-Prüfung (ab Werk an, abschaltbar) und Issues für „Fehler melden“ (du fügst den Text selbst ein oder sendest ihn per E-Mail); Issues sind öffentlich |

## Docker-Abbild: Pakete aus Alpine Linux

Das fertige Abbild `ghcr.io/layerholm/layerholm` enthält neben Layerholm Pakete aus Alpine Linux, darunter `clamav`, `samba-client`, `ffmpeg`, `wget` und BusyBox unter GPL oder LGPL. Beim Bau des Abbilds entsteht im Abbild die Datei
`/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`. Sie nennt jedes mit `apk` installierte Paket mit Version, Lizenz und dem Ordner in `aports`, aus dem Alpine es gebaut hat.
Auslesen: `docker run --rm --entrypoint cat ghcr.io/layerholm/layerholm /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`.

**Quelltext:** Den Quelltext der Pakete findest du im Repository `aports` von Alpine (https://gitlab.alpinelinux.org/alpine/aports), mit dem Tag der Alpine-Fassung des Abbilds. Zusätzlich bieten die Autoren von Layerholm schriftlich an, den Quelltext der GPL- und LGPL-Pakete im Abbild auf Anfrage zu liefern. Das Angebot mit Frist und Kosten steht im Abbild in `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md`.
Schreib dazu ein Issue unter https://github.com/layerholm/layerholm/issues und nenne Paket und Version. Das ist eine Auskunft und keine Rechtsberatung.
Wer das Abbild nicht ziehen will, baut es selbst (`docker compose up -d --build`) und lädt die Pakete damit direkt von Alpine.

## Schrift in PDF-Belegen

Für PDF-Rechnungen und ZUGFeRD bettet Layerholm eine Schrift ein, die **auf dem Rechner bereits installiert** ist
(sie wird nicht mit dem Programm verteilt): unter Linux die freie Schrift **DejaVu Sans** (installiert `install.sh`
bzw. das Docker-Abbild aus den Paketquellen; Lizenz: Bitstream Vera / Arev Fonts, frei verwendbar, das Einbetten in
Dokumente ist erlaubt), unter Windows Arial. Eingebettet wird nur der Teil mit den benutzten Zeichen.
Etikettendrucker werden nach den öffentlich dokumentierten Befehlssätzen der Hersteller angesteuert (Brother Raster
Command Reference, Zebra ZPL), ohne fremden Code.

Die mitgelieferten **PDF-Anleitungen** (`layerholm/public/*.pdf`, gebaut mit [`tools/build-booklets.mjs`](https://github.com/layerholm/layerholm/blob/main/tools/build-booklets.mjs) aus [`docs/handbook.md`](https://github.com/layerholm/layerholm/blob/main/docs/handbook.md), [`docs/setup.md`](https://github.com/layerholm/layerholm/blob/main/docs/setup.md) und [`docs/introduction.md`](https://github.com/layerholm/layerholm/blob/main/docs/introduction.md)) sind in
Segoe UI und Consolas gesetzt (die Stile nennen Arial als Ersatzschrift). Diese Schriften stammen vom Windows-Rechner, auf dem die PDFs
gebaut werden, und sind in die PDFs eingebettet. Nach der Schriften-FAQ von Microsoft darf man Windows-Schriften in Dokumente einbetten; bei
Segoe UI und Consolas steht im Einbettungs-Kennzeichen (`fsType`) „bearbeitbar“. Die Schriftdateien selbst werden nicht weitergegeben.

Auszug aus der Lizenz von SpoolmanDB:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software … The above
> copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
> (MIT License, Copyright (c) 2024 Donkie)

## Marken

Bambu Lab, Bambu Studio, AMS, Prusa, PrusaSlicer, PrusaLink, Klipper, Moonraker, OctoPrint, OrcaSlicer, Spoolman,
Home Assistant, Shelly, Tasmota, FRITZ!Box, FRITZ!DECT, Telegram, ntfy, Polymaker, Sunlu, eSun, Etsy, PayPal, DATEV, WhatsApp,
ZUGFeRD, XRechnung, Printables, MakerWorld und alle anderen
genannten Namen sind Marken ihrer jeweiligen Inhaber. Layerholm ist ein unabhängiges Projekt und steht in keiner
Verbindung zu diesen Herstellern; die Namen werden nur genannt, um zu beschreiben, womit die App zusammenarbeitet.

## Lizenz und Haftung (Kurzfassung)

Layerholm ist **Open Source** unter der AGPL-3.0 (verbindlich sind `LICENSE` und die Zusatzbedingungen in `NOTICE`).
Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter oder lässt
andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten.
Verkaufen ist erlaubt, unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine
Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht. Es gibt keine Gewähr.

Für Nutzer in Deutschland gilt: Die Autoren stellen Layerholm unentgeltlich bereit und haften nur für Vorsatz und grobe
Fahrlässigkeit sowie für arglistig verschwiegene Mängel. Die Haftung für Schäden aus der Verletzung von Leben, Körper oder
Gesundheit und nach dem zwingenden Produkthaftungsrecht bleibt unberührt.

## Abbildungen

Die Druckerzeichnungen und Symbole in der App sind eigene, vereinfachte Darstellungen, keine Herstellergrafiken.
