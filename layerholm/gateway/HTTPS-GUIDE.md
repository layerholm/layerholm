# HTTPS für den Gast-Zugang: Anleitung für Einsteiger

Was hier steht: wie du den Gast-Zugang hinter einem Reverse-Proxy (ein vorgeschalteter Webserver) mit HTTPS ins Internet stellst. Was woanders steht: Einrichtung des Gast-Zugangs in [../INSTALLATION.md](https://github.com/layerholm/layerholm/blob/main/layerholm/INSTALLATION.md), Aufbau und Variablen in [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

> **Teilweise erprobt:** Beim Autor lief der Gast-Zugang hinter Caddy mit HTTPS aus dem Internet, mit echten Gästen. Andere Proxys sind
> ungeprüft. Die Beispiele folgen der Dokumentation der Programme. Probiere sie zuerst ohne echte Gäste aus.

Der Gast-Zugang spricht an **zwei Stellen** HTTPS:

1. **Gäste → Gast-Zugang (Port 3100).** Gäste kommen aus dem Internet. Hier braucht es ein Zertifikat, dem Browser vertrauen, also eine eigene
   Domain oder einen DynDNS-Namen (einen oft kostenlosen Namen, der auf deinen Anschluss zeigt).
2. **App → Gast-Zugang (Port 3101).** Diese Verbindung läuft immer über HTTPS. Nur wenn App und Gast-Zugang auf **demselben Gerät** laufen, ist
   `http://127.0.0.1:3101` erlaubt (dann entfällt dieser Schritt). Sonst genügt ein selbst erzeugtes Zertifikat, dem du die App einmal
   vertrauen lässt. Einen Schalter, der https abschaltet, gibt es nicht.

Port 3101 bleibt trotzdem ein interner Port: Gib ihn nie im Router frei.

## Du bist selbst verantwortlich

Öffnest du den Gast-Zugang für das Internet, betreibst du ihn selbst. Du trägst die Verantwortung für die Daten deiner Gäste und für den Zugang, nicht der Autor
der Software (siehe [`docs/legal/DISCLAIMER.md`](https://github.com/layerholm/layerholm/blob/main/docs/legal/DISCLAIMER.md)). Dazu gehört, dass Dienste dazwischen Daten sehen:

- Der **Reverse-Proxy** sieht die Internetadresse der Gäste und führt womöglich ein Protokoll. Du bestimmst, was er speichert und wie lange.
- Der **DynDNS-Anbieter** sieht die öffentliche Internetadresse deines Anschlusses, nicht die deiner Gäste.
- Die **Zertifizierungsstelle** (zum Beispiel Let's Encrypt) sieht den Namen deiner Adresse. Zertifikate stehen in öffentlichen Protokollen.

Nutzt du den Gast-Zugang auch für Kunden, brauchst du Impressum und Datenschutzerklärung (Schalter *Gäste sind auch Kunden* in den Einstellungen der App).
Lass die Texte prüfen, bevor du sie nutzt. Der Datenschutzhinweis des Gast-Zugangs nennt diese Dienste in allgemeiner Form. Passe ihn an, wenn bei dir andere laufen.

## Ein Reverse-Proxy macht beides

Ein Reverse-Proxy nimmt HTTPS an und reicht die Anfrage an den Gast-Zugang weiter. Am einfachsten ist **Caddy**: Er holt und erneuert
Zertifikate selbst. Die App-Installation kann ihn mitbringen (`WITH_PROXY=1 bash layerholm/install.sh`, siehe `layerholm/INSTALLATION.md`).
Hast du schon Nginx Proxy Manager oder einen Proxy auf dem NAS, geht dasselbe mit dessen Oberfläche: zwei Hosts anlegen, Ziele wie unten.

### Schritt 1: Gäste von außen (Port 3100)

1. Besorge einen Namen, z. B. `gaeste.meine-domain.de` (eigene Domain oder DynDNS wie DuckDNS, ddnss). Er muss auf deinen Router zeigen.
2. Im Router: Port 443 auf den Rechner mit dem Proxy weiterleiten. **Nur 443**, nie 3100 oder 3101.
3. Caddy-Datei (`/etc/caddy/Caddyfile`):

   ```
   gaeste.meine-domain.de {
       reverse_proxy 127.0.0.1:3100 {
           header_up X-Forwarded-For {remote_host}
       }
   }
   ```
   Die Zeile `header_up` sichert zusätzlich ab: Caddy **überschreibt** damit die Kopfzeile `X-Forwarded-For` mit der Adresse des Gasts. Der Gast-Zugang liest die letzte Adresse der Kette, die kein eingetragener Proxy ist. Einträge, die ein Gast selbst vorn hineinschreibt, zählen deshalb nicht. Überschreibt der Proxy, steht nur noch die echte Adresse darin.
   Bei **anderen Proxys** gilt dasselbe: Nginx `proxy_set_header X-Forwarded-For $remote_addr;` (nicht `$proxy_add_x_forwarded_for`), Nginx Proxy Manager im Feld „Custom Nginx Configuration“ dieselbe Zeile, Traefik und HAProxy so einstellen, dass sie die Kopfzeile des Clients nicht übernehmen (`forwardedHeaders.trustedIPs` leer lassen bzw. `option forwardfor` mit `http-request del-header X-Forwarded-For` davor). Zusätzlich muss der Proxy `X-Forwarded-Proto` selbst setzen.
   Schreibe keine `log`-Zeile dazu. Caddy führt ohne sie kein Zugriffsprotokoll, so bleibt keine Internetadresse länger als die 7 Tage, die der Gast-Zugang sie speichert. Willst du eines, gib ihm höchstens 7 Tage (`roll_keep_for 168h`). Das Journal des Rechners gehört systemd: mit `MaxRetentionSec=7d` unter `[Journal]` in `/etc/systemd/journald.conf.d/layerholm.conf` behält es ebenfalls höchstens 7 Tage.
4. In der Umgebung des Gast-Zugangs (`gateway.env` im Datenordner): `GATEWAY_PROXY=1` und `GATEWAY_COOKIE_SECURE=1`.
5. **Läuft der Proxy auf einem anderen Gerät** als der Gast-Zugang (NAS, Nginx Proxy Manager, Docker-Netz): trage seine Adresse in
   `GATEWAY_PROXY_ADDRESSES` ein, z. B. `GATEWAY_PROXY_ADDRESSES=192.168.178.5`. Ohne den Eintrag bekommen alle Gäste von außen „403“,
   obwohl sie HTTPS benutzen. Der Gast-Zugang erkennt einen Proxy nur an dieser Adresse.
6. Gast-Zugang und Proxy neu starten. Erlaube dann in der App unter *Mehr › Gäste* den *Zugang von außen* und tippe auf *Speichern* (ab Werk aus; dafür muss die App den Gast-Zugang schon erreichen, siehe Schritt 2). Teste im Handy-Browser **mit Mobilfunk** (nicht im WLAN): `https://gaeste.meine-domain.de/guest`.

**Was der Gast-Zugang bei HTTPS zusätzlich tut.** Erkennt er die Verbindung als HTTPS (direkt mit `GATEWAY_COOKIE_SECURE=1` oder über den eingetragenen Proxy mit `X-Forwarded-Proto: https`, den Caddy von selbst setzt), sendet er die Kopfzeile `Strict-Transport-Security` mit 180 Tagen (`max-age=15552000`, ohne Unterdomänen) und nennt das Sitzungs-Cookie `__Host-…`. Der Browser der Gäste merkt sich dann, die Adresse nur noch über HTTPS zu öffnen. Das ist gewollt, wirkt aber 180 Tage lang: Stellst du den Namen später auf reines HTTP zurück, kommen die Gäste mit diesen Browsern nicht mehr hinein. Ohne `GATEWAY_COOKIE_SECURE=1` sendet der Gast-Zugang auf einer Verbindung ohne HTTPS weder die Kopfzeile noch das Präfix. Mit dem Wert sendet er beides immer, und der Browser speichert das Cookie über reines HTTP nicht: Melde dich dann auch im Heimnetz über die HTTPS-Adresse an. Cookies unter dem früheren Namen liest der Gast-Zugang weiter, über HTTPS aber nur mit `__Host-`. Wer noch ein Cookie ohne diese Vorsilbe hat, meldet sich einmal neu an.

### Schritt 2: App → Gast-Zugang (Port 3101)

Die App muss den Gast-Zugang über HTTPS erreichen. Dafür bekommt der Gast-Zugang (oder ein Proxy davor) ein Zertifikat, und die App lernt, ihm zu
trauen. Der Weg mit Caddy und einem eigenen Zertifikat, auch auf demselben Gerät:

1. Caddy legt mit `tls internal` ein eigenes Zertifikat an:

   ```
   gaeste.intern:3443 {
       tls internal
       reverse_proxy 127.0.0.1:3101
   }
   ```
   `gaeste.intern` ist ein frei gewählter Name. Trage ihn auf dem Rechner der App in die Datei `/etc/hosts` ein (Windows:
   `C:\Windows\System32\drivers\etc\hosts`), zeigend auf die Adresse des Proxys, z. B. `127.0.0.1 gaeste.intern`.
2. Kopiere das Stammzertifikat von Caddy auf den Rechner der App. Unter Linux liegt es meist in
   `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`.
3. Sag der App, dass sie diesem Zertifikat vertraut: Umgebungsvariable `NODE_EXTRA_CA_CERTS=/pfad/zu/root.crt` (unter Linux in
   `/etc/default/layerholm`). Das ist eine Einstellung von Node, nicht von Layerholm.
4. Trage in der App-Umgebung ein: `GATEWAY_URL=https://gaeste.intern:3443`. Laufen beide auf demselben Linux-Rechner, hat der Installer `GATEWAY_URL` und `GATEWAY_KEY_FILE` schon eingetragen: Ändere dann nur die Adresse. Der Schlüssel zeigt auf die Kopie `gateway-key.json` im Datenordner der App, denn den Ordner des Gast-Zugangs darf die App nicht lesen. Bei zwei Geräten kopierst du `sync-key.json` aus dem Datenordner des Gast-Zugangs zur App und gibst bei `GATEWAY_KEY_FILE` diesen Pfad an.
   Starte die App neu.
5. Der Proxy muss `127.0.0.1:3101` erreichen; der Gast-Zugang selbst bindet 3101 weiter nur an `127.0.0.1`.

Alle Einstellungen des Gast-Zugangs stehen in [docs/architecture.md §5.11](https://github.com/layerholm/layerholm/blob/main/docs/architecture.md#511-guest-gateway-gateway).

## Kurzweg auf Linux: `gateway-https.sh`

Auf einem Linux-Rechner mit Caddy erledigt ein Skript Schritt 1 für dich:

```
bash /opt/layerholm/gateway/gateway-https.sh gaeste.meine-domain.de --dry-run   # zeigt nur, was passieren würde
bash /opt/layerholm/gateway/gateway-https.sh gaeste.meine-domain.de
```

Es setzt in `gateway.env` die Werte `GATEWAY_PROXY=1`, `GATEWAY_COOKIE_SECURE=1` und `GATEWAY_HOST=127.0.0.1` (andere Zeilen bleiben stehen) und hängt den Caddy-Block mit `header_up` an, falls er fehlt. Hat dein Caddyfile den Block schon ohne diese Zeile, ändert das Skript ihn nicht und warnt: Trage die Zeile dann von Hand ein. Danach startet es den Gast-Zugang neu und lädt Caddy. Ein zweiter Lauf ändert nichts. Das Skript ist nicht hinter einem echten Proxy geprüft.

## Firewall und Ports

| Port | Wer | Erlaubt |
|---|---|---|
| 443 | Gäste → Proxy | im Router auf den Rechner mit dem Proxy weiterleiten |
| 3100 | Proxy → Gast-Zugang | nur lokal oder im Heimnetz, nie im Router |
| 3101 | App → Gast-Zugang | nur `127.0.0.1`, nie im Router, keine Firewall-Regel |

Unter Windows legt das Setup nur für 3100 eine Regel an (privates Netz, eigenes Subnetz). Unter Docker veröffentlichst du 3100 nur, wenn ein Proxy davorsteht.

## Protokolle und Dritte: wer sieht was

Ein Reverse-Proxy macht aus deinem Gast-Zugang ein öffentliches Angebot. Das hat Folgen für die Daten deiner Gäste, die du in deinem Datenschutzhinweis und im Verarbeitungsverzeichnis nennst.

- **Zugriffsprotokoll des Proxys.** Caddy, Nginx und Nginx Proxy Manager schreiben je Anfrage Zeit, IP-Adresse, Adresse und Antwortcode in eine Datei. Diese Datei hat Layerholm nicht im Griff. Stelle ihre Aufbewahrung ein (zum Beispiel 7 Tage, wie das IP-Protokoll des Gast-Zugangs) oder schalte das Zugriffsprotokoll ab.
- **`X-Forwarded-For`.** Der Gast-Zugang liest die Gast-Adresse aus dieser Kopfzeile, wenn sie vom Proxy kommt (`GATEWAY_PROXY=1`, bei einem Proxy auf einem anderen Gerät mit `GATEWAY_PROXY_ADDRESSES`). Er speichert die vollständige Adresse höchstens 7 Tage im IP-Protokoll (du kannst eine kürzere Zeit einstellen). Kommt eine Anfrage von außen nicht über den Proxy, antwortet der Gast-Zugang mit 403.
- **Router und DynDNS-Anbieter.** Der Anbieter deines DynDNS-Namens sieht, von welcher Adresse du den Namen aktualisierst. Ein Router mit Protokoll kann Verbindungen zu Port 443 aufzeichnen.
- **Zertifikatsprotokolle.** Ein Zertifikat von Let's Encrypt (auch das von Caddy) trägt die Zertifizierungsstelle in öffentliche Protokolle ein (Certificate Transparency). Dort steht dein Domainname, den jeder nachschlagen kann. Das lässt sich nicht verhindern. Wähle den Namen entsprechend (kein Klarname im Host).
- **Keine Cloud-Proxys und Tunnel.** Dienste wie Cloudflare Proxy oder Tunnel sehen den ganzen Verkehr im Klartext, auch Passwörter bei der Anmeldung. Nimm sie nicht für den Gast-Zugang, es sei denn, du hast sie als Auftragsverarbeiter in deinem Verzeichnis aufgeführt.
- **Impressum.** Der Gast-Zugang zeigt eine Impressumsseite erst, wenn du den Schalter *Gäste sind auch Kunden* einschaltest und den Text einträgst. Wer den Gast-Zugang öffentlich im Internet anbietet, prüft selbst, ob ein Impressum nötig ist.

## Wenn es nicht klappt

| Meldung | Ursache |
|---|---|
| Gäste sehen „Von außen geht die Anmeldung nur über eine verschlüsselte Verbindung“ | Proxy nicht eingetragen (`GATEWAY_PROXY=1`, `GATEWAY_PROXY_ADDRESSES`), der Proxy setzt `X-Forwarded-Proto` nicht, oder die Adresse beginnt mit `http://` |
| Gäste sehen „Die Anmeldung ist hier im Moment nicht freigeschaltet, auch nicht im WLAN zu Hause“ (Docker, Add-on) oder „… nur im Heimnetz möglich“ | *Zugang von außen* steht unter *Mehr › Gäste* auf aus |
| Die App zeigt „Gast-Zugang nicht erreichbar“, dahinter steht „Gast-Zugang https://… nicht erreichbar (…)“ | App vertraut dem Zertifikat nicht (`NODE_EXTRA_CA_CERTS`), Name stimmt nicht mit dem Zertifikat überein, oder der Proxy läuft nicht |
| Nach dem Zertifikatswechsel geht nichts mehr | Das Stammzertifikat hat sich geändert: Schritt 2.2 und 2.3 wiederholen, App neu starten |

Mehr zu Sicherheit und Ports steht in `SECURITY.md` im Hauptordner des Projekts (nicht im Paket).
