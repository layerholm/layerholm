# Layerholm – alte Namen und alte Fassungen

Was hier steht: was mit Daten von vor dem 26.12.2026 zu tun ist und welche alten Namen weiter gelten (Variablen, API-Pfade). Das brauchst du nur, wenn du eine ältere Fassung hattest. Was woanders steht: Installieren und Aktualisieren in [INSTALLATION.md](INSTALLATION.md), Technik für Betreiber in [OPERATION.md](OPERATION.md).

Die Erweiterungen von Home Assistant heißen seit Version 2026.2 Apps (früher Add-ons). Hier steht weiter „Add-on“.

## Daten von vor dem 26.12.2026

Layerholm liest keine Daten aus Fassungen von vor dem 26.12.2026. Beim Start, beim Update und beim Zurückspielen sagt es das und ändert nichts. Bring solche Daten zuerst in v2026.12.29 und aktualisiere dann: v2026.12.29 stellt Datenbank, Ordner, Sicherungen und Einstellungen auf die heutigen Namen um. Der Gast-Zugang bleibt bei solchen Daten aus: Er schreibt den Hinweis ins Protokoll und öffnet keinen Port.

Hatte deine alte Fassung noch keine Konten, fragt die App beim ersten Aufruf nach dem Update nach einem Admin-Konto. Ein Eintrag im Papierkorb aus der Zeit davor bleibt liegen und lässt sich nicht zurückholen. Er verschwindet mit Ablauf seiner 30 Tage.

**Beiseitegelegte Namen.** Hat ein früheres Update eine Tabelle, Spalte oder Einstellung als `<Name>_aside_<Datum>` beiseitegelegt, meldet *Mehr › Status* sie weiter. Prüfe, ob du etwas daraus brauchst, und lösche den Rest mit `node lib/db/names-rollback.js --drop-aside --data <Datenordner>`, während die App steht. Beiseitegelegte Tabellen löscht die App nach 90 Tagen selbst.

## Was nicht mehr gilt

Diese alten Namen kennt die Fassung nicht mehr. Passe Skripte an, die sie noch nutzen:

- die Schalter `--passwort-zuruecksetzen` und `--2fa-zuruecksetzen` des Servers, die deutschen Schalter der Windows-Skripte außer `-KeinBrowser` und `-KeinDialog` (sie stehen in alten Autostart-Einträgen)
- die deutschen Namen der MCP-Werkzeuge, ihrer Eingaben und Antworten
- die deutschen Schlüssel der Funktionsschalter in `PUT /api/settings`
- Pfade und Felder, die nur die eigene Oberfläche genutzt hat, und deutsche Wörter als Werte in Anfragen (zum Beispiel `fehl` als Druckergebnis; die App lehnt es ab)
- die Protokolle 9 und 10 zwischen App und Gast-Zugang. Beide Seiten brauchen mindestens v2026.12.29.
- die deutschen Namen in den Antworten des Gast-Zugangs. Ist auf einem Gerät noch eine Gast-Seite von vor dem 26.12.2026 offen, lade sie neu.

Wer noch das Sitzungs-Cookie aus der Zeit vor dem Namen Layerholm hat, meldet sich neu an.

## Docker mit dem Ordner `daten`

`docker-compose.yml` nennt den Host-Ordner `./data` (früher `./daten`). Hast du schon einen Ordner `daten`, behalte ihn:

1. Trage in der neuen `docker-compose.yml` die Zeile `./daten:/data` ein (statt `./data:/data`). Du musst nichts umbenennen.
2. Packst du ein neues Paket aus, ersetzt es deine `docker-compose.yml`. Trage die Zeile dann wieder ein.
3. Vergisst du es, startet die App leer und sagt es auf der Einrichtungsseite („Dein Datenordner ist leer“) und im Protokoll. Lege dann **kein Konto an**: Halte Layerholm an, ändere die Zeile auf `./daten:/data` und starte neu.

Verschiebe oder benenne nichts: `mv daten data` verschachtelt die Daten in `data/daten`, wenn `data` schon da ist.

## Netzwerkfreigabe

Die Freigabe heißt weiter `druckdateien`, und ihre Unterordner `Drucke`, `Warteschlange` und `Bibliothek` bleiben, weil du sie am PC siehst. Hast du einen NAS-Ordner nach `/data/druckdateien` eingehängt, hat v2026.12.29 `printfiles` als Verknüpfung darauf angelegt. Hänge ihn künftig als `/data/printfiles` ein. Unter Linux lässt `install.sh` die Freigabe dort, wo die Verknüpfung hinzeigt.

## Neue Namen der Umgebungsvariablen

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

## Alte API-Pfade und Felder

Die Pfade der folgenden Tabelle haben englische Namen bekommen. **Die alten Pfade gelten weiter.** Es sind die Pfade, die Dritte aufrufen oder die in gedruckten Unterlagen stehen: Exporte, das Umzugspaket, Etikettendateien, Rechnungen und die Schnittstelle für API-Schlüssel.

- Layerholm schreibt alte Pfade am Eingang auf den neuen Namen um, noch vor jeder Prüfung. Anmeldung, Rolle, Schutz vor fremden Seiten und abgeschaltete Funktionen gelten für alte und neue Pfade gleich.
- Es gibt keine Weiterleitung, auch ein `POST` mit Inhalt kommt an.
- Die Antworten tragen die neuen Feldnamen.

Je Pfadform schreibt Layerholm höchstens eine Zeile pro Stunde ins Protokoll („Alter API-Pfad … ist veraltet“), insgesamt höchstens 50 Zeilen pro Stunde. Zahlen, Schlüssel und freie Pfadteile zählen als `*`. Die Tabelle der Pfade liegt in `lib/http/api-aliases.tsv`.

Auch alte Feldnamen in Anfragen nimmt die App weiter an, zum Beispiel `zeitraum` für `period`. Sie zählt sie unter *Mehr › Status › Alte Namen*. Die Liste liegt in `lib/http/field-aliases.tsv`.

Bei Bereichen mit Unterpfaden gilt die Spalte „Unterpfade“ für jeden Teil hinter dem Bereich. Nummern und Schlüssel bleiben unberührt.

| Alter Bereich | Neuer Bereich | Unterpfade (alt → neu) |
|---|---|---|
| `/api/export` | `/api/export` | `drucke.csv` → `prints.csv`, `kosten.csv` → `costs.csv`, `lager.csv` → `stock.csv` |
| `/api/komfort` | `/api/comfort` | `bericht` → `report`, `etikett` → `label`, `leiste` → `tabbar`, `startseite` → `startpage`, `alles.zip` → `all.zip` |
| `/api/labels` | `/api/labels` | `anlegen` → `create`, `bogen.html` → `sheet.html`, `deckel.3mf` → `cap.3mf`, `etikett.svg` → `label.svg`, `fach.3mf` → `compartment.3mf`, `muster.3mf` → `sample.3mf`, `teil.svg` → `part.svg` |
| `/api/rechnung` | `/api/invoices` | `gutschrift` → `credit-note`, `mahnung` → `reminder`, `mahnungen` → `reminders`, `mahnliste` → `reminder-list`, `storno` → `cancel`, `zahlung` → `payment`, `angebot` → `quote`, `auswahl` → `selection`, `buch` → `ledger`, `buch.csv` → `ledger.csv`, `offen` → `open`, `projekt` → `project`, `pruefen` → `check`, `steuerart` → `tax-mode` |
| `/api/schnittstelle` | `/api/interface` | – |
| `/api/umzug` | `/api/migration` | `ha-kopie` → `ha-copy`, `einspielen` → `restore`, `liste` → `list`, `stand` → `state` |
| `/api/verkauf` | `/api/sales` | `dsgvo` → `gdpr`, `jahr.csv` → `year.csv`, `namen` → `names`, `kalender` → `calendar`, `tag` → `day`, `kunden` → `customers`, `personen` → `people`, `jahre` → `years`, `tafel` → `board` |

## Zurück auf v2026.12.29

Die Datenbank bleibt, wie sie ist: Seit v2026.12.29 sind nur Tabellen und Spalten dazugekommen. Es geht nur das Programm zurück, je Installationsweg wie in [INSTALLATION.md](INSTALLATION.md).
