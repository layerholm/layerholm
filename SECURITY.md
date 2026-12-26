# Sicherheit

Was hier steht: wie du eine Sicherheitslücke meldest, wie Layerholm Daten und Zugriffe schützt und was `install.sh` auf dem Rechner ändert. Was woanders steht: Einrichtung in [layerholm/INSTALLATION.md](layerholm/INSTALLATION.md), Haftung in [docs/legal/DISCLAIMER.md](docs/legal/DISCLAIMER.md), die Vorlage für den Datenschutz in [docs/legal/PROCESSING-RECORD.md](docs/legal/PROCESSING-RECORD.md).

## Eine Sicherheitslücke melden

Bitte **nicht** als öffentliches Issue melden. Stattdessen vertraulich über
**Security › Report a vulnerability** in diesem Repository
(GitHub *Private vulnerability reporting*).

Hilfreich sind:

- betroffene Version (steht in der App unter *Mehr › Status*),
- wie man das Problem nachstellen kann,
- was ein Angreifer damit erreichen könnte.

Layerholm ist ein privates Hobbyprojekt. Zusagen zu Antwort, Korrektur oder Tempo gibt es nicht. Gib bis zur Veröffentlichung einer Korrektur
keine Einzelheiten weiter.

Bitte **keine echten Zugangsdaten, Adressen oder Kundendaten** in die Meldung schreiben, auch nicht vertraulich. Beschreibe den Weg
mit Beispielwerten.

Steht Leib und Leben auf dem Spiel (Brand, Qualm, überhitzter Drucker), trenne zuerst den Strom. Das ist kein Fall für eine Meldung.

## Unterstützte Versionen

Sicherheitskorrekturen gibt es nach bestem Wissen für die jeweils neueste Version, ohne Zusage zu Dauer oder Tempo (siehe [DISCLAIMER.md](docs/legal/DISCLAIMER.md)). Ein Update
spielst du ein, wie in [layerholm/INSTALLATION.md](layerholm/INSTALLATION.md) unter *Update einspielen* beschrieben. Die Daten bleiben
dabei erhalten.

## Was Layerholm schützt

- Gespeicherte Zugangscodes, Passwörter und Tokens gehen nicht an den Browser. Ausnahmen für Admins: Den Schlüssel der Waage zeigt die App an,
  neue API-Schlüssel, Webhook-Geheimnisse und den Wiederherstellungscode der Sicherungen nur einmal.
- Anmeldung mit Benutzerkonten und Rollen; die App lehnt Anfragen aus dem Internet ohne HTTPS ab. Unter Docker und im
  Home-Assistant-Add-on erkennt sie das oft nicht, weil Anfragen scheinbar aus dem Heimnetz kommen: Gib Port 3000 (im Add-on auch 8443) nie ins
  Internet frei. Die optionale Gast-Pforte hat eine eigene, strengere Regel (siehe unten).
- Hochgeladene Dateien von Gästen werden mit ClamAV geprüft (falls installiert).
- Befehle an Drucker (Live-Steuerung, Datei senden, AMS-Fach, Notfall-Knopf, Rauchmelder-Anbindung) sind **ab Werk aus**. Beim
  Einschalten fragt die App nach. Jeder Befehl, den du an einen Drucker schickst, braucht eine Bestätigung, hält Temperaturgrenzen ein und steht im Protokoll. Der Rauchmelder schaltet im Alarm die Steckdosen ohne Rückfrage ab.
- Die App umgeht keine Schutzfunktion der Drucker-Firmware.
- Verbindest du Home Assistant über MQTT mit TLS, verschlüsselt die App die Verbindung, prüft aber das Zertifikat des Brokers nicht. Nimm deshalb
  nur einen Broker in deinem Heimnetz.
- Der Geräteschlüssel der Waage (`scale_key`) steht im Klartext in den Einstellungen der Datenbank. Die Datenbank und ihre Sicherungen gehören
  deshalb nur in vertrauenswürdige Hände; eine verschlüsselte Sicherung (Passwort) schützt ihn mit. Waage und Chip-Leser teilen sich ab Werk diesen einen Schlüssel; ein getrennter Schlüssel für den Chip-Leser ist wählbar.
- Es gibt keine Telemetrie. Die Autoren betreiben keinen Server, an den die App Daten schickt. Eine neue Installation fragt von selbst nur GitHub nach neuen Versionen. Die Update-Prüfung ist ab Werk an, du kannst sie abschalten. Sie beginnt nach dem Einrichtungsassistenten, spätestens nach 24 Stunden, und fragt dann zweimal am Tag. GitHub sieht dabei die Adresse deines Servers und dass Layerholm fragt. Deine Daten schickt die App nicht mit. Die Filament-Datenbank (SpoolmanDB) lädt die App erst, wenn du Rollen anlegst oder darin suchst, die Texte der Bambu-Meldungen erst, wenn du einen Bambu-Drucker angelegt hast, die TigerTag-Listen erst, wenn du Spulen-Chips liest. Hat ein Eintrag im Einkaufszettel einen Shop-Link, fragt die Preisprüfung den Shop von selbst (abschaltbar). Alle Ziele mit Anlass und Inhalt stehen in [PROCESSING-RECORD.md](docs/legal/PROCESSING-RECORD.md), Abschnitt „Verbindungen nach außen und Empfänger“. „Fehler melden“ sendet nichts:
  Die App zeigt dir einen Text mit Version, System, Druckermodellen und Kurzdiagnose. Du kopierst ihn und fügst ihn selbst in ein Issue ein. Issues sind öffentlich. Die Datei `.gitignore` hält Datenbank, Sicherungen und `.env` aus
  dem Repository. Eine Prüfung des Repositorys auf Geheimnisse steht in [CHECK-CHANGELOG.md](docs/CHECK-CHANGELOG.md).

## Was install.sh auf dem Rechner ändert

Diese Tabelle nennt jede Datei, die install.sh außerhalb des Programmordners anlegt oder ändert, wer sie schreibt und wie du sie zurücknimmst.
Ein Test prüft, dass jeder Pfad der Tabelle in install.sh vorkommt. Unter Docker, Home Assistant und Windows gilt sie nicht.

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

Rückgängig machen: `bash layerholm/install.sh --remove --keep-data` nimmt Dienste, Programm, Samba-Freigabe und den Caddyfile von
Layerholm weg und lässt die Daten liegen. Ohne `--keep-data` löscht es auch die Daten. Die Systempakete (Samba, Caddy, ClamAV, Tesseract) bleiben;
am Ende nennt das Skript den Befehl, mit dem du sie entfernst.

## HTTPS-Skript (optional, nur Linux)

Fehlt `acme.sh`, lädt `https-setup.sh` das Installationsskript von `https://get.acme.sh` und führt es als root aus. Layerholm prüft dieses
Skript vorher nicht, weder mit Signatur noch mit Prüfsumme. Willst du das nicht, installiere `acme.sh` vorher selbst. Dann nimmt
`https-setup.sh` deine Installation.

## Update-Helfer (optional, ab Werk aus, nur Linux und Proxmox)

Der Helfer ist der einzige Teil von Layerholm, der auf Wunsch mit allen Rechten (root) Neues einspielt. Du bekommst ihn nur mit `WITH_UPDATE_HELPER=1`, und die App nutzt ihn nur mit dem Schalter *Updates auf Klick einspielen*. **Geprüft** in einem Proxmox-Container mit Debian 12.

**Was er darf und was nicht**

- Er startet, wenn die App die Datei `update-request` im Datenordner anlegt. Von dort liest er einen Versionsnamen mit festem Muster, sonst nichts. Er liest mit den Rechten der App und folgt keiner Verknüpfung.
- Er lädt nur von `github.com/layerholm/layerholm`, nur über HTTPS. Die Adresse steht fest im Skript.
- Er spielt nur ein Paket ein, dessen Signatur (Ed25519) zum öffentlichen Schlüssel im installierten Helfer passt. Signiert sind Versionsname, Prüfsumme und Größe. Ein altes Paket unter neuem Namen fällt damit auf.
- Er nimmt nur eine neuere, fertige Version, keine Vorabversion und keinen Entwurf.
- Skript, Schlüssel und Dienstdateien gehören root. Die App kann sie nicht ändern.

**Was offen bleibt**

- **Wer den privaten Schlüssel stiehlt** und zusätzlich ein Release auf GitHub anlegen kann, bekommt auf jedem Rechner mit eingeschaltetem Helfer alle Rechte, sobald dort jemand auf *Update starten* klickt.
- **Ein Fehler in einer signierten Version** kommt genauso mit allen Rechten an. Die Signatur sagt, wer das Paket gebaut hat, nicht, dass es fehlerfrei ist.
- **Eine übernommene App** kann ein Update auf eine neuere, signierte Version anstoßen. Sie kann kein eigenes Paket unterschieben und keine ältere Version erzwingen.
- **`install.sh` arbeitet als root auch im Datenordner**, der der App gehört, so wie beim Update von Hand. Wer die App übernommen hat, kann das mit dem Helfer selbst auslösen, sobald eine neuere Version da ist.
- **Wer GitHub übernimmt**, kann Updates zurückhalten. Du erfährst dann nichts von neuen Versionen.

Ausschalten geht mit dem Schalter in der App. Ganz weg ist der Helfer mit `bash layerholm/install.sh --remove-update-helper`. Wie du selbst signierst und was bei verlorenem Schlüssel gilt, steht in [operations-and-packages.md](docs/operations-and-packages.md).

## Was liegt wo, mit welchen Rechten, wer liest mit

| Was | Wo | Rechte | Wer liest mit | Prüfung |
| --- | --- | --- | --- | --- |
| Einstellungen mit `SMB_PASSWORD` und Zugangsdaten | `/etc/default/layerholm` | 0640 oder enger (install.sh setzt 0600) | root und systemd; die App erbt die Werte als Umgebung | Mehr › Status warnt ab 0644 |
| Datenbank mit Passwort-Hashes der Konten | `/var/lib/layerholm/layerholm.db` | 0640 oder enger | Benutzer `layerholm`; der Ordner ist 750, die Pforte kommt nicht hinein | Die App zieht die Rechte beim Start auf 0640 zu (auch `-wal`, `-shm`); Mehr › Status warnt, wenn das nicht klappt |
| Schlüsselkopie für die Pforte | `/var/lib/layerholm/gateway-key.json` | 0600 | nur Benutzer `layerholm` | Mehr › Status warnt |
| Schlüssel der Gäste-Kapseln | `/var/lib/layerholm/gateway-capsule.key` | 0600 | nur Benutzer `layerholm` | Mehr › Status warnt |
| Sync-Schlüssel der Pforte | `/var/lib/layerholm-gateway/sync-key.json` | 0600 | nur Benutzer `layerholm-gateway` | von der Pforte selbst erzwungen |
| Zugangsdaten für die DNS-Anbieter (acme.sh, nur mit `https-setup.sh`) | `/root/.acme.sh/account.conf` | 0600 | nur root | acme.sh setzt sie; die App liest sie nie |

Mehr › Status warnt, wenn eine dieser Dateien offener ist als in der Tabelle. Die Warnung blockiert nichts. Die Zeile nennt den Befehl zum Zuziehen,
zum Beispiel `chmod 0640 /etc/default/layerholm`. Unter Windows gibt es keine Unix-Rechte, dort entfällt die Prüfung.

## Gast-Pforte (optional, ab Werk aus)

Die Gast-Pforte ist ein zweites, kleines Programm mit eigener Datenbank für Gäste (Einladung, Konto, Anmeldung). Sie hält Namen,
Passwort-Hash, Zwei-Faktor-Geheimnis und Ersatzcode-Hashes der Gäste. Ihr Gäste-Port (3100) und ihr interner Port (3101) sind nicht
gleich zu behandeln:

- **Port 3101 nie nach außen freigeben.** Er ist nur für die App gedacht, bindet ab Werk auf 127.0.0.1 und verlangt signierte Anfragen.
  Die App spricht mit der Pforte immer über https. Läuft die Pforte auf einem anderen Gerät, stellst du einen Reverse-Proxy (zum Beispiel
  Caddy oder nginx) mit Zertifikat davor und trägst dessen https-Adresse bei `GATEWAY_URL` ein. Nur auf demselben Gerät (`localhost`,
  `127.0.0.1`) ist http erlaubt. Einen Schalter, der https abschaltet, gibt es nicht. Eine Anleitung für Einsteiger steht in
  [layerholm/gateway/HTTPS-GUIDE.md](layerholm/gateway/HTTPS-GUIDE.md).
- **Port 3100 nur hinter HTTPS ins Internet.** Die Pforte lehnt Anfragen von außen ohne HTTPS selbst ab (403), sie erkennt „verschlüsselt“
  aber nur über einen eingetragenen Reverse-Proxy: `GATEWAY_PROXY=1`, die Adresse des Proxys in `GATEWAY_PROXY_ADDRESSES` (Vorgabe: nur
  dasselbe Gerät, `127.0.0.1` und `::1`) und `GATEWAY_COOKIE_SECURE=1`. Läuft der Proxy auf einem anderen Gerät und fehlt seine Adresse,
  bekommen alle Gäste von außen 403. `GATEWAY_ALLOW_HTTP_FROM_OUTSIDE=1` schaltet den Zwang ab und gehört nur in ein abgesichertes Netz;
  über eine einfache Router-Weiterleitung auf Port 3100 liefen dann Passwort und Sitzungs-Cookie unverschlüsselt.
- **Proxy setzt `X-Forwarded-For` selbst.** Die Pforte liest die letzte Adresse der Kette. Hängt ein Proxy die Adresse nur an, schreibt ein Gast von außen eine
  Heimnetz-Adresse vorn in den Kopf und gilt als „innen“. Bei Caddy überschreibt `header_up X-Forwarded-For {remote_host}` den Kopf, bei anderen Proxys gilt dasselbe
  (siehe [layerholm/gateway/HTTPS-GUIDE.md](layerholm/gateway/HTTPS-GUIDE.md)). Hinter Caddy lief das im Internet. Andere Proxys sind ungeprüft.
- **Zugang von außen.** Er ist ab Werk aus. Du wählst Zwei-Faktor oder ein starkes Kennwort. Eine schärfere Wahl beendet Außen-Sitzungen, die sie nicht erfüllen.
- **Notfall-Sperre und Sicherheitsmeldungen.** Der Admin sperrt die Pforte mit einem Knopf auf der Seite *Gäste*: Sitzungen enden, Einladungen verfallen, laufende Uploads
  brechen ab. Sicherheitsmeldungen (Anmeldebremsen, Virenfund, auffällige Abrufe, geänderte Programmdateien) laufen über ntfy oder Telegram, auf Wunsch zusätzlich per E-Mail,
  ohne Namen und Inhalte. Beides ist nicht mit echten Gästen geprüft.
- **HSTS und Cookie-Präfix.** Die Pforte sendet `Strict-Transport-Security` und setzt das Sitzungs-Cookie mit dem Präfix `__Host-` nur, wenn die Verbindung HTTPS ist: direkt oder über einen eingetragenen Proxy, der `X-Forwarded-Proto: https` meldet. Auf einer reinen HTTP-Verbindung (zum Beispiel im Heimnetz) sendet sie beides nicht, damit ein Browser sich nicht auf HTTPS festlegt, das es dort nicht gibt.
- **Alte Namen der Umgebungsvariablen.** Die Variablen der Pforte heißen jetzt `GATEWAY_*` (früher `PFORTE_*`). Die alten Namen gelten weiter und stehen mit einer Hinweiszeile im Protokoll; die Tabelle steht in `INSTALLATION.md` und `layerholm/shared/legacy-env.tsv`.
- **Innen und außen unter Docker.** Hinter dem Portproxy von Docker (auch im Home-Assistant-Add-on) kommen alle Gäste scheinbar von einer Adresse im Docker-Netz. Die Pforte zählt dort jeden Gast ab Werk als „außen“. Als „innen“ gelten nur Netze in `GATEWAY_INNER_NETWORKS`. Unter Linux, Proxmox und Windows bleibt es bei der echten Quelladresse.
- **API-Schlüssel der App** (auch ein KI-Assistent) dürfen an einem Wunsch von Gästen nichts entscheiden und nichts schreiben, was beim Gast ankommt:
  keine Antwort, keine Rückfrage, kein Annehmen oder Ablehnen, keinen Status, keinen Wunschtermin, kein „Fertig bis“, keine Teile oder Materialangaben und
  kein Löschen (403). Die Stufe des zugehörigen Projekts dürfen sie ändern, zum Beispiel für eine Automatik „gedruckt“. Lesen geht, ohne Namen.
- **Virenscan.** Ist `GATEWAY_CLAMD` eingetragen, ist `GATEWAY_CLAMD_STRICT` ab Werk an: Die Pforte nimmt keine Datei an, die clamd nicht prüfen kann. Ohne clamd scannt nur die App.
- **Gehärteter Dienst (Linux).** `install.sh` schreibt den Dienst der App mit `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectKernel*`, `RestrictSUIDSGID` und `LockPersonality`. Auf frischem Debian lief die Installation damit.
- **Protokoll und Daten.** Die Pforte schreibt je sicherheitsrelevantem Vorgang eine Zeile in ihr Protokoll (stdout, bei systemd ins
  Journal), mit gekürzter Adresse des Absenders und Konto-Nummer. IP-Einträge löscht die Pforte nach höchstens 7 Tagen (du kannst eine kürzere Zeit einstellen); das Protokoll der App kürzt Adressen. Das gilt für ihre eigenen Daten, nicht für das
  Journal des Rechners: Begrenze es selbst (`SystemMaxUse`, `MaxRetentionSec` in `journald.conf`). Abgelaufene Konten und Einladungen werden
  nach 30 Tagen gelöscht (einstellbar). Der Hinweis für Gäste nennt das IP-Protokoll und die Fristen.
- **Schlüssel nie ins Repository.** `layerholm/gateway/data/sync-key.json` und `gateway.env` stehen in `.gitignore`. Wer den Schlüssel
  hat, kann Befehle an die Pforte schicken.
- **Sicherungen und gelöschte Gäste.** Alte Sicherungen enthalten gelöschte Gäste bis zum Ablauf ihrer Aufbewahrung. Die Löschliste merkt sich
  nur eine Kennung, keinen Namen, und löscht den Gast nach einem Zurückspielen wieder.
- **Verzeichnis der Verarbeitungstätigkeiten.** Eine ausfüllbare Vorlage (keine Rechtsberatung) steht in
  [PROCESSING-RECORD.md](docs/legal/PROCESSING-RECORD.md).
- Übernimmt jemand die Pforte, sieht er die Konten-Daten der Gäste, aber nicht die Daten der App.
- **Kapsel in der App.** Die App hält eine verschlüsselte Kopie der Gast-Konten (`gateway-capsules.json`, Geheimnisse mit AES-256-GCM, die Namen im
  Klartext). Der Schlüssel dazu (`gateway-capsule.key`) liegt ab Werk im selben Datenordner; mit `GATEWAY_CAPSULE_KEY_FILE` legst du ihn an einen anderen Ort. Das schützt nur vor versehentlichem Mitlesen. Wer den
  Datenordner samt Schlüssel bekommt, kann die Kapsel öffnen. Echten Schutz bietet erst eine verschlüsselte Sicherung mit Passwort.
- **Alter Stand der Pforte.** Wird der Datenordner der Pforte durch einen älteren ersetzt, gelten dort gelöschte und gesperrte Zugänge wieder, bis die
  App vergleicht. Sie tut das nach ihrem Start, nach einer Unterbrechung, bei neuer Datenbank, beim Neuaufbau und sonst alle fünf Minuten. In dieser Zeit kann
  sich so ein Gast anmelden. Der Vergleich macht die Pforte nur strenger (sperren, befristen, löschen, alte Links schließen, Zugang von außen). Passwörter,
  zweite Faktoren und beendete Sitzungen holt er nicht zurück, weil die App sie nicht als Wahrheit führt. Die Abfrage dafür enthält keine Geheimnisse und keine Namen.
- **Gelöschte Gastdaten.** Die Pforte überschreibt gelöschte Inhalte in der Datenbank (`secure_delete`). Solange der Prozess läuft, kann ein
  gelöschter Name aber noch in der WAL-Datei (`gateway.db-wal`) stehen. Die App setzt `secure_delete` ebenfalls und leert das Schreibprotokoll (WAL) nach einer Gast-Löschung.

Einrichtung und Stand stehen im [README](README.md#gast-pforte-optional-ab-werk-aus).

## Was nicht dazugehört

Fehler ohne Sicherheitswirkung bitte als normales Issue melden (Vorlagen unter *Issues*). Steuer- und Rechtsfragen zum Einzelfall
beantwortet das Projekt nicht.
