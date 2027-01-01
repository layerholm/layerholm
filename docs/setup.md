<!--{div .md-only}-->

# Layerholm – Installation und Einrichtung

Was hier steht: Systemanforderungen, Installation auf allen Systemen, Drucker verbinden, Zugriff von unterwegs, Update und Sicherung. Was woanders steht: Die ersten Schritte in [quickstart.md](quickstart.md), die Bedienung in [handbook.md](handbook.md), die Kurzvorstellung in [introduction.md](introduction.md).

<!--{/div}-->

<style>.adv { display: inline-block; font-size: 8.5pt; font-weight: 600; color: var(--warn); border: 1px solid var(--warn); border-radius: 4mm; padding: .2mm 2.5mm; margin-left: 2mm; vertical-align: middle; letter-spacing: .02em; font-family: "Segoe UI", Arial, sans-serif; }</style>

<!--{div .cover}-->

<!--{div .kicker tight}-->
Installation und Einrichtung · Stand Januar 2027
<!--{/div}-->

# Layerholm

<!--{div .sub tight}-->
Erst klären, was du brauchst. Dann installieren und einrichten: Systemanforderungen, Installation auf Proxmox, NAS, Raspberry Pi, Home Assistant oder Windows, Drucker, Zugriff von unterwegs, Gäste, Benachrichtigungen, Sicherung.<br><b>Du musst das nicht lesen.</b> Schlag nach, wenn du etwas suchst. Neu hier? Fang mit dem Heft „Schnellstart“ an.
<!--{/div}-->

<div class="feat">
    <span>Systemanforderungen</span><span>Installation im Container</span>
    <span>Drucker verbinden</span><span>Lager und Etiketten</span>
    <span>Netzlaufwerk</span><span>ntfy und Telegram</span>
    <span>KI und Steckdosen</span><span>Update, Sicherung, Fehlersuche</span>
  </div>

<!--{div .artwork}-->

<img class="d" src="../booklets/images/desk-set-printer.jpg" alt="Layerholm am PC: Einstellungen für Drucker">

<img class="m" src="../booklets/images/mob-set-other.jpg" alt="Layerholm am Handy: Einstellungen Drucken für andere">

<!--{/div}-->

<div class="foot"><span>Wie du die App benutzt: Heft <b>„Handbuch“</b>. Alle Adressen und Namen hier sind Beispiele.</span><span>Für Admins</span></div>

<!--{/div}-->

<!--{section .kap #contents}-->

## Inhalt

<!--TOC-->
- [1. Systemanforderungen](#1-systemanforderungen)
- [2. Installieren in 15 Minuten](#2-installieren-in-15-minuten)
- [3. Begriffe kurz erklärt](#3-begriffe-kurz-erklärt)
- [4. Installation von Hand](#4-installation-von-hand-für-fortgeschrittene)
- [5. Ohne Proxmox: Raspberry Pi, Docker und NAS, Home Assistant, Windows](#5-ohne-proxmox-raspberry-pi-docker-und-nas-home-assistant-windows-für-fortgeschrittene)
- [6. Erster Start und Benutzer](#6-erster-start-und-benutzer)
- [7. Drucker verbinden](#7-drucker-verbinden)
- [8. Lager einrichten](#8-lager-einrichten)
- [9. Benachrichtigungen: ntfy, Telegram und E-Mail](#9-benachrichtigungen-ntfy-telegram-und-e-mail)
- [10. Drucken für Freunde einrichten](#10-drucken-für-freunde-einrichten)
- [11. Zugriff: Handy, Adresse, unterwegs, HTTPS](#11-zugriff-handy-adresse-unterwegs-https)
- [12. HTTPS Schritt für Schritt](#12-https-schritt-für-schritt-für-fortgeschrittene)
- [13. Filamentprofile aus dem Slicer einspielen](#13-filamentprofile-aus-dem-slicer-einspielen-für-fortgeschrittene)
- [14. Druckordner und Netzlaufwerk](#14-druckordner-und-netzlaufwerk)
- [15. KI einrichten (optional)](#15-ki-einrichten-optional-für-fortgeschrittene)
- [16. Strom: Steckdosen, Leerlauf, PV](#16-strom-steckdosen-leerlauf-pv)
- [17. Anbindungen und Schnittstellen](#17-anbindungen-und-schnittstellen)
- [18. NFC-Aufkleber und Chips](#18-nfc-aufkleber-und-chips-für-fortgeschrittene)
- [19. Update, Sicherung, Speicherplatz](#19-update-sicherung-speicherplatz)
- [20. Modell-Bibliothek: Ablageort und NAS-Ordner](#20-modell-bibliothek-ablageort-und-nas-ordner)
- [21. Fehlersuche und Befehle](#21-fehlersuche-und-befehle-für-fortgeschrittene)
- [Anhang. Waage (ESP32)](#anhang-waage-esp32-läuft)
<!--/TOC-->

<!--{div .tip tight}-->
**Lizenz und Haftung:** Layerholm ist Open Source unter der AGPL-3.0. Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten. Verkaufen ist erlaubt, unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht. Verbindlich ist allein der Lizenztext (Dateien `LICENSE` und `NOTICE` im Paket, auch unten in den Einstellungen). Die Software wird ohne Gewähr bereitgestellt; die Nutzung erfolgt auf eigene Gefahr. 3D-Drucker nie unbeaufsichtigt laufen lassen.
<!--{/div}-->

<!--{style="margin-top:9mm"}-->
### Zu diesem Heft

Dieses Heft richtet sich an die Person, die Layerholm installiert und einstellt (Rolle **Admin**). Es beginnt mit den **Systemanforderungen**: Klär zuerst, was du brauchst, und installiere dann. Danach kommen Installation, erster Start, Drucker und Lager; Zugriff von unterwegs, HTTPS und die übrigen Themen folgen, wenn du sie brauchst. Wie du die App im Alltag benutzt, steht im Heft **„Handbuch“**. In der App selbst hilft der Knopf **?** oben rechts mit Suche und häufigen Fragen.

Alle IP-Adressen und Namen hier sind Beispiele (Heimnetz `192.168.1.x`). Die eigenen Werte zeigt das Installationsskript bzw. der Router.

<!--{div .tip .warn tight}-->
**Zugangsdaten bleiben auf deinem Layerholm-Rechner:** LAN-Zugangscode des Druckers, Telegram-Token, API-Schlüssel, Passwörter für FRITZ!Box und Home Assistant werden nur auf dem Server gespeichert und nie wieder angezeigt. Gib sie nicht in Chats, Foren oder Screenshots weiter.
<!--{/div}-->

<!--{.small}-->
Fristen und Regeln, die hier genannt werden (z. B. zu Rechnungen), haben den Stand November 2026.

<!--{/section}-->

<!--{section .kap #e1}-->

## 1. Systemanforderungen

<!--{.lead}-->
Layerholm ist sparsam: ein kleiner Linux-Container reicht. Es braucht kein Cloud-Konto und läuft komplett im Heimnetz.

<table class="t">
    <tr><th style="width:40mm">Bereich</th><th>Mindestens</th><th style="width:58mm">Hinweis</th></tr>
    <tr><td><b>Server</b></td><td>Debian 12/13, Ubuntu 22.04/24.04 oder Raspberry Pi OS (64 Bit), als <b>Proxmox-Container (LXC)</b>, VM, Raspberry Pi oder kleiner PC; alternativ <b>Docker</b> (NAS), <b>Home Assistant</b> mit Apps (früher Add-ons) oder <b>Windows</b></td><td>Erprobt: Proxmox-LXC mit Debian 12, Windows 11 und Docker auf Debian 12. Das Add-on lief in einer Home-Assistant-Test-VM. Raspberry Pi (4 oder 5; Pi 3 geht, ist aber knapp), Ubuntu, ARM und NAS sind vorbereitet, aber noch nicht an echter Hardware geprüft (Kapitel 5).</td></tr>
    <tr><td>Prozessor</td><td>1 Kern</td><td></td></tr>
    <tr><td>Arbeitsspeicher</td><td>512 MB (die App selbst braucht ca. 100 MB, der Gast-Zugang, ein eigenes Programm, zusätzlich ca. 60 MB; mit Gast-Zugang plane 200 MB für Layerholm ein). Der Virenscanner ClamAV, den das Linux-Skript mitbringt, braucht beim Prüfen rund 1 GB, beim Nachladen seiner Signaturen kurz bis 2 GB. Plane diesen Speicher ein oder lass ihn mit <code>NO_CLAMAV=1</code> weg.</td><td>Gemessen mit Node.js 24 unter Windows, im Leerlauf und unter kleiner Last (600 Anfragen): App 90–95 MB, Gast-Zugang 55–61 MB, aufgerundet. Unter Linux liegen die Werte in ähnlicher Höhe, dort nicht gemessen. Eine eigene KI (mit dem Programm Ollama auf deinem Rechner) läuft getrennt und braucht deutlich mehr.</td></tr>
    <tr><td>Festplattenspeicher</td><td>4 GB, besser 8 GB, <b>mit Modell-Bibliothek 20–50 GB</b></td><td>Druckdateien, Archiv und Fotos wachsen mit jedem Druck (meist 1–20 MB je Datei). Nutzt du die <b>Modell-Bibliothek</b> (eigene STL/3MF), plane den Platz für deine Sammlung ein, STL-Dateien haben oft 10–100 MB, 3MF-Projekte mehr. Ein Speicherwächter schützt vor voller Platte; vergrößern geht jederzeit (Kapitel 19).</td></tr>
    <tr><td>Software</td><td>Linux: Node.js 24, Python 3, Samba; der Webserver Caddy nur auf Wunsch. Windows-Setup: bringt alles mit, nur Python fürs Auslesen von Bestell-Mails installierst du selbst. <code>start-windows.cmd</code>: Node.js ab 24</td><td>Installiert das Skript selbst (Caddy nur mit <code>WITH_PROXY=1</code>, Kapitel 4). Optional <code>ffmpeg</code> für den Zeitraffer und für Kamerabilder aller Bambu-Modelle außer A1, A1 mini, P1P und P1S: unter Linux <code>apt install -y ffmpeg</code>; im Docker-Abbild und im Home-Assistant-Add-on schon enthalten.</td></tr>
    <tr><td><b>Netz</b></td><td>Server und Drucker im selben Heimnetz, feste IP-Adressen empfohlen</td><td>Ins Internet gehen Installation und Updates, die Update-Prüfung (ab Werk an), die Filament-Datenbank, bei Bambu die Fehlertexte, die TigerTag-Liste, Virensignaturen, die Preisprüfung, Benachrichtigungen, Shelly Cloud und Cloud-KI. Wann was passiert, steht im Handbuch unter „Sendet Layerholm Daten an die Entwickler?“.</td></tr>
    <tr><td><b>Drucker</b></td><td>Bambu Lab: A1 mini, A1, A2L, P1P, P1S, P2S, P3C, X1C, X1E, X2D, H2S, H2D, H2C, H3C<br>Andere Hersteller über <b>Klipper (Moonraker)</b>, <b>OctoPrint</b> oder <b>PrusaLink</b> (Prusa MK4/MK4S, XL, MINI, CORE One) sowie Creality K1/K2 ohne Root (Testphase). Nur lesen: Raise3D Pro2 und, als Beta, Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X (alle drei ungeprüft)</td><td>Bambu: LAN-Zugangscode, je nach Firmware Entwicklermodus. Andere: API-Key bzw. PrusaLink-Passwort (Kapitel 7). Moonraker ist der Dienst, über den die App Klipper-Drucker abfragt. Der Entwicklermodus ist ein Schalter am Bambu-Drucker (Kapitel 7). Drucker ohne Schnittstelle: Drucke von Hand erfassen.</td></tr>
    <tr><td><b>Geräte</b></td><td>Aktueller Browser: Chrome, Edge, Firefox, Safari; Android oder iPhone</td><td>NFC direkt in der App: Android mit Chrome und HTTPS.</td></tr>
  </table>

### Verbindungen vom Server zum Drucker

<table class="t">
    <tr><th style="width:30mm">Port</th><th>Wofür</th></tr>
    <tr><td><code>8883</code></td><td>Status, AMS, Fortschritt (MQTT, ein Meldeprotokoll für Geräte, hier verschlüsselt)</td></tr>
    <tr><td><code>990</code></td><td>Druckdatei beim Start holen (FTPS, verschlüsselte Dateiübertragung, gleicher Zugangscode)</td></tr>
    <tr><td><code>322</code> / <code>6000</code></td><td>Kamerabild: A1, A1 mini, P1P und P1S über 6000, die übrigen Bambu-Modelle über 322 (braucht <code>ffmpeg</code>)</td></tr>
    <tr><td><code>7125</code></td><td>Klipper/Moonraker: Status, Datei, Druckhistorie (HTTP); Kamera über den Webserver des Druckers (Port 80)</td></tr>
    <tr><td><code>80</code> (oder eigener)</td><td>OctoPrint und PrusaLink: Status, Datei, Kamera (HTTP)</td></tr>
    <tr><td><code>9999</code> / <code>8080</code></td><td>Creality K1/K2 ohne Root (Testphase): Stand der Original-Firmware über 9999 (nur lesen); Kamera nur K1-Serie über 8080 (MJPEG, eine Folge von Einzelbildern)</td></tr>
  </table>

<!--{.small}-->
Die Ports 8883, 990, 322 und 6000 gelten für Bambu Lab, 7125 und 80 für die anderen Schnittstellen, 9999 und 8080 für Creality ohne Root. Über 990 lädt die App mit der Funktion „Datei an Bambu senden und starten“ auch Dateien auf den Drucker.

Im Heimnetz musst du dafür normalerweise nichts einstellen. Nur wenn Server und Drucker in getrennten Netzen (VLANs) hängen, müssen diese Ports erlaubt sein.

### Optional

- **Benachrichtigungen:** App *ntfy* (ohne Konto) oder *Telegram*.
- **KI** für Bestellmails unbekannter Shops: eigener Ollama-Rechner oder ein API-Schlüssel (Claude, OpenAI-kompatibel).
- **Mess-Steckdosen:** Shelly (Gen2+), Tasmota, FRITZ!DECT 200/210 oder alles, was Home Assistant kennt.
- **HTTPS:** eine eigene Domain oder ein DynDNS-Name (ein oft kostenloser Name, der auf deinen Anschluss zeigt, z. B. DuckDNS, deSEC, ddnss) für ein echtes Zertifikat, ohne Portfreigabe.
- **QR-Deckel und Fachschilder:** ein Mehrfarbdrucker, der zwei Farben (Weiß und Schwarz) in derselben Schicht drucken kann, z. B. Bambu Lab mit AMS, Prusa mit MMU oder XL mit mehreren Köpfen, Creality mit CFS, ein Werkzeugwechsler. Ein Farbwechsel per Pause reicht nicht, weil QR-Code und Untergrund in denselben Schichten liegen.
- Die Druckdatei (3MF) kennt die Farbzuordnung für Bambu Studio und OrcaSlicer; in anderen Slicern ordnest du die beiden Teile „Schild“ und „QR-Code“ von Hand den zwei Farben zu.

<!--{/section}-->

<!--{section .kap #e0}-->

## 2. Installieren in 15 Minuten

<!--{.lead}-->
Die kurze Fassung mit Bildern steht im Heft **„Schnellstart“** (vier Seiten). Du brauchst keine IT-Kenntnisse. Such dir den Weg aus, der zu dem passt, was du schon hast. Alles andere in diesem Heft ist nur für besondere Wünsche.

<!--{div .tip tight}-->
**Woher bekomme ich Layerholm?** Lade die aktuelle Version von der GitHub-Seite des Projekts unter „Releases“ herunter: **github.com/layerholm/layerholm**. Dort liegen die Pakete:<br>Windows: `Layerholm-Setup.exe` · Proxmox: `proxmox-install.sh` und `layerholm.tar.gz` · Raspberry Pi, Linux und Docker: `layerholm.tar.gz` · Home Assistant: `layerholm-ha-addon.tar.gz`.
<!--{/div}-->

<table class="t">
    <tr><th style="width:45mm">Du hast …</th><th>Nimm</th><th style="width:52mm">Gut zu wissen</th></tr>
    <tr><td>einen <b>Windows-PC</b>, der oft läuft</td><td><b>Weg A: Windows-Setup</b>, Doppelklick, fertig</td><td>Layerholm läuft, solange der PC an ist</td></tr>
    <tr><td>einen <b>Proxmox-Server</b></td><td><b>Weg B: ein Befehl</b> in der Proxmox-Shell</td><td>am bequemsten für den Dauerbetrieb</td></tr>
    <tr><td>einen <b>Raspberry Pi</b> 4 oder 5 (Pi 3 geht, ist aber knapp) oder willst dir einen kaufen</td><td><b>Weg C: ein Befehl</b> auf dem Pi (Raspberry Pi OS 64 Bit)</td><td>sparsam, läuft rund um die Uhr</td></tr>
    <tr><td>ein <b>NAS</b> mit Docker (Synology, QNAP, Unraid, TrueNAS) oder Home Assistant</td><td>Kapitel 5, Docker Schritt für Schritt bzw. Add-on</td><td>läuft auf dem Gerät, das sowieso durchläuft</td></tr>
  </table>

### Weg A, Windows

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Layerholm-Setup.exe** herunterladen (siehe Kasten oben) und doppelklicken.
1. Zeigt Windows ein blaues Fenster „Der Computer wurde durch Windows geschützt“: auf **Weitere Informationen** und dann **Trotzdem ausführen** klicken. (Die Warnung kommt bei Programmen ohne gekauftes Signatur-Zertifikat. Lade das Setup nur von der GitHub-Seite des Projekts herunter, dann kannst du es so starten.)
1. „Ja“ bei der Frage nach Administratorrechten. Klicke auf der ersten Seite **Ich akzeptiere die Vereinbarung** an, vorher bleibt „Weiter“ grau. Danach **Weiter** bis **Installieren**. Lass Datenordner und Port unverändert. Die Seite *Bereit zur Installation* zeigt vor dem Start alle Angaben: Zielordner, Datenordner, Port, Zugriff auf den Datenordner und ob das Heimnetz Zugriff bekommt. Bei einem Update steht „(übernommen)“ hinter den Werten, die du von der bisherigen Installation behältst.
1. Lass auf der letzten Seite **Layerholm jetzt im Browser öffnen** angehakt und klick auf **Fertigstellen**. Layerholm trägt den **Einrichtungscode** selbst ein. Fragt der Browser später danach, zeigt ihn im Startmenü **Layerholm Einrichtungscode**. Damit ist die Installation fertig. Weiter geht es mit „Danach“ unten.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/win-setup-licence.png" alt="Bildschirmfoto (PC): Setup, erste Seite mit der Lizenzvereinbarung" style="max-height:62mm"><figcaption><span class="chip">PC</span>„Ich akzeptiere …“ anklicken, dann „Weiter“</figcaption></figure>

<figure class="desk"><img src="../booklets/images/win-setup-reach.png" alt="Bildschirmfoto (PC): Setup, Seite Erreichbar" style="max-height:62mm"><figcaption><span class="chip">PC</span>Wer darf Layerholm aufrufen? Die Vorgabe passt meist</figcaption></figure>

<!--{/div}-->

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/win-setup-ready.png" alt="Bildschirmfoto (PC): Setup, Seite Bereit zur Installation" style="max-height:62mm"><figcaption><span class="chip">PC</span>Alle Angaben auf einen Blick, dann „Installieren“</figcaption></figure>

<figure class="desk"><img src="../booklets/images/win-setup-done.png" alt="Bildschirmfoto (PC): Setup, letzte Seite mit dem Einrichtungscode" style="max-height:62mm"><figcaption><span class="chip">PC</span>Letzte Seite mit Einrichtungscode (Beispiel)</figcaption></figure>

<!--{/div}-->

<!--{.small}-->
Die App läuft danach als Windows-Dienst: Sie startet mit dem PC von selbst, auch ohne Anmeldung, und bleibt unsichtbar im Hintergrund. Im Startmenü öffnet **Layerholm** die App. Nach dem Hochfahren ist sie nach etwa 10 Sekunden erreichbar (im Test auf einem virtuellen PC, auf echter Hardware nicht geprüft).

<!--{.small}-->
**Wieder entfernen:** *Einstellungen › Apps › Installierte Apps › Layerholm › ⋯ › Deinstallieren*. Deine Daten bleiben im Datenordner und werden bei einer neuen Installation wieder benutzt. Willst du sie auch löschen oder woanders weiter nutzen, lies in Kapitel 5 den Abschnitt „Windows mit dem Setup“.

### Weg B, Proxmox

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Die Dateien **proxmox-install.sh** und **layerholm.tar.gz** herunterladen (siehe Kasten oben) und auf den Proxmox-Host kopieren (z. B. mit WinSCP in den Ordner `/root`).
1. In der Proxmox-Oberfläche links den **Knoten** anklicken (den Rechnernamen, nicht einen Container) und oben rechts **„&gt;_ Shell“** öffnen.
1. Eintippen und Enter drücken:<pre>bash proxmox-install.sh</pre>
1. Das Skript stellt ein paar Fragen, z. B. nach Nummer, Name und Arbeitsspeicher. Drücke jedes Mal **Enter**, die Vorschläge passen. Nach ein paar Minuten steht dort die Adresse, z. B. `http://layerholm.local:3000`. Ganz am Ende stehen der **Einrichtungscode** und ein fertiger Link. Öffnest du den Link im Browser, trägt Layerholm den Code selbst ein.

<!--{.small}-->
Das Skript legt einen neuen Container an und installiert Layerholm darin. An anderen Containern, VMs oder Einstellungen ändert es nichts. Den Container selbst anlegen: Kapitel 4.

<!--{.small}-->
**Die Frage „Webserver Caddy dazu …? (1 = ja, 0 = nein)“**: Enter (= 0) reicht. Mit **1** richtet das Skript zusätzlich den Webserver Caddy im Container ein. Dann geht die Adresse auch ohne `:3000` und später HTTPS mit dem Helfer aus Kapitel 12. Hast du schon einen Reverse-Proxy (ein vorgeschalteter Webserver) im Heimnetz (z. B. Nginx Proxy Manager), lass es bei 0.

### Weg C, Raspberry Pi <span class="adv">noch nicht an einem echten Gerät geprüft</span>

<ol style="padding-left:5mm;margin:0 0 2mm">
    <li>Mit dem <b>Raspberry Pi Imager</b> (von raspberrypi.com) <b>Raspberry Pi OS (64-bit)</b> auf die Speicherkarte schreiben, „Lite“ ohne Bildschirm reicht.</li>
    <li>Wenn der Imager fragt, ob du Einstellungen anpassen willst: <b>Ja</b>, Rechnername <code>layerholm</code>, Benutzername und Passwort, das <b>WLAN</b> (falls du kein LAN-Kabel nutzt) und unter <i>Dienste</i> <b>SSH</b> einschalten.</li>
    <li>Karte in den Pi stecken, einschalten, ein paar Minuten warten. Das Paket <code>layerholm.tar.gz</code> vom PC auf den Pi kopieren (z. B. mit WinSCP oder <code>scp layerholm.tar.gz BENUTZER@layerholm.local:</code>).</li>
    <li>Am Pi anmelden (WinSCP-Terminal, PuTTY oder <code>ssh BENUTZER@layerholm.local</code>) und eintippen:<pre>tar -xzf layerholm.tar.gz
sudo bash layerholm/install.sh</pre></li>
    <li>Nach 10–15 Minuten im Browser <code>http://layerholm.local:3000</code> öffnen. Am Ende nennt <code>install.sh</code> den <b>Einrichtungscode</b> und einen fertigen Link, der ihn gleich einträgt; später liest du ihn mit <code>sudo cat /var/lib/layerholm/setup-code.txt</code>.</li>
  </ol>

<!--{.small}-->
Lieber mit Docker? Das geht auf dem Pi genauso wie auf einem NAS (Kapitel 5), das Abbild baut sich für ARM 64 Bit selbst.

### Danach (bei allen Wegen)

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Beim ersten Öffnen gibst du den **Einrichtungscode** ein (nach dem Windows-Setup und über den fertigen Link steht er schon da) und legst dann dein **Benutzerkonto** an (Name und Passwort). Der Code schützt die Einrichtung davor, dass ein anderes Gerät im Heimnetz das erste Konto anlegt. Rät ein Gerät falsch, sperrt es nur sich selbst, dein Gerät mit dem richtigen Code kommt weiter hinein. Kommen von vielen Geräten zusammen zu viele falsche Codes, sperrt Layerholm die Eingabe falscher Codes für höchstens zehn Minuten; ein Neustart hebt die Sperre sofort auf.
1. Ein **Assistent** führt dich in fünf kurzen Schritten durch den Rest: Funktionen wählen, **Drucker im Netz suchen** (Bambu Lab wird automatisch gefunden, du tippst nur den Zugangscode vom Drucker-Display ab), App per **QR-Code aufs Handy** holen, Sicherung, erste Rolle, oder mit **Beispieldaten** erst einmal ausprobieren. Mit **Assistent beenden** brichst du jederzeit ab.
1. Nach dem Assistenten fragt Layerholm „Soll ich dir die App kurz zeigen?“. Mit **Ja** startet die **Tour**, sieben kurze Schritte durch die App. Später startest du sie über das **?** oben mit **Tour starten**.
1. Ab dann benutzt du Layerholm. Die Daten werden jede Nacht automatisch gesichert.

<!--{div .pair .mobs}-->

<figure class="mob"><img src="../booklets/images/mob-start-code.jpg" alt="Bildschirmfoto (Handy): Einrichtungscode eingeben"><figcaption><span class="chip m">Handy</span>Einrichtungscode (Beispiel)</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-start-assistant.jpg" alt="Bildschirmfoto (Handy): Assistent, Drucker verbinden"><figcaption><span class="chip m">Handy</span>Der Assistent</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-start-tour.jpg" alt="Bildschirmfoto (Handy): Tour, Schritt 1 von 7"><figcaption><span class="chip m">Handy</span>Die Tour</figcaption></figure>

<!--{/div}-->

<!--{div .tip tight}-->
**Die App ist nicht erreichbar?** An `:3000` hinter der Adresse gedacht? Statt `layerholm.local` die IP-Adresse nehmen (z. B. `http://192.168.1.50:3000`), die steht am Ende der Installation bzw. im Router (FRITZ!Box: *Heimnetz › Netzwerk*, Gerät „layerholm“). Handy und Layerholm müssen im selben WLAN bzw. Heimnetz sein.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e0b}-->

## 3. Begriffe kurz erklärt

<!--{.lead}-->
Wörter, die in diesem Heft vorkommen, in einem Satz erklärt.

<table class="t" style="break-inside: auto">
    <thead><tr><th style="width:42mm">Begriff</th><th>Bedeutung</th></tr></thead>
    <tr><td><b>Heimnetz</b></td><td>Alle Geräte, die an deinem Router hängen (WLAN oder Kabel): PC, Handy, Drucker, Layerholm.</td></tr>
    <tr><td><b>IP-Adresse</b></td><td>Die „Hausnummer“ eines Geräts im Heimnetz, z. B. <code>192.168.1.50</code>. Steht im Router oder am Display des Geräts.</td></tr>
    <tr><td><b>Port</b></td><td>Die „Türnummer“ an einem Gerät, z. B. <code>:3000</code> hinter der Adresse. Meist musst du dich darum nicht kümmern.</td></tr>
    <tr><td><b>.local-Name</b></td><td>Ein Name statt der IP-Adresse, z. B. <code>layerholm.local</code>. Handy und PC finden das Gerät damit von selbst.</td></tr>
    <tr><td><b>Server</b></td><td>Ein Rechner, der durchläuft und Programme für andere bereitstellt, hier: der Rechner, auf dem Layerholm läuft.</td></tr>
    <tr><td><b>Proxmox</b>, <b>Container</b></td><td>Proxmox verwaltet mehrere kleine, getrennte „Rechner im Rechner“ (Container). Layerholm bekommt einen eigenen.</td></tr>
    <tr><td><b>Dienst</b></td><td>Ein Programm, das im Hintergrund läuft und mit dem Rechner startet, ohne Fenster.</td></tr>
    <tr><td><b>Shell</b>, <b>Terminal</b></td><td>Ein Fenster, in das du Befehle eintippst. Nur für Weg B und Fortgeschrittene nötig.</td></tr>
    <tr><td><b>SSH</b></td><td>Anmeldung an einem anderen Rechner über das Netz, um dort Befehle einzutippen (z. B. mit PuTTY oder <code>ssh</code>).</td></tr>
    <tr><td><b>LXC</b></td><td>Die Art von Container, die Proxmox anlegt, ein schlanker „Rechner im Rechner“.</td></tr>
    <tr><td><b>Docker:</b> <b>Abbild</b></td><td>Docker startet Programme in einem fertig gepackten Abbild (Image), auf NAS-Geräten weit verbreitet.</td></tr>
    <tr><td><b>PUID / PGID</b></td><td>Benutzer- und Gruppennummer, mit denen ein Docker-Container auf seine Ordner zugreift.</td></tr>
    <tr><td><b>LAN-Zugangscode</b></td><td>Achtstelliger Code am Display eines Bambu-Lab-Druckers (<i>Einstellungen › Netzwerk</i>). Damit darf Layerholm mitlesen.</td></tr>
    <tr><td><b>AMS</b></td><td>Die Mehrfarb-Einheit von Bambu Lab mit mehreren Rollen.</td></tr>
    <tr><td><b>Netzlaufwerk</b>, <b>Freigabe</b></td><td>Ein Ordner auf einem anderen Gerät, den du am PC wie eine eigene Festplatte öffnest.</td></tr>
    <tr><td><b>Geslicte Datei</b></td><td>Die fertige Druckdatei aus dem Slicer (z. B. <code>.gcode.3mf</code>), das Modell, schon in Schichten zerlegt.</td></tr>
    <tr><td><b>FTPS</b></td><td>Verschlüsselte Dateiübertragung; so holt Layerholm Druckdateien vom Bambu-Drucker.</td></tr>
    <tr><td><b>MQTT</b></td><td>Eine Art Briefkasten, über den Geräte im Heimnetz Nachrichten austauschen, Bambu-Drucker und Home Assistant nutzen ihn.</td></tr>
    <tr><td><b>Token</b>, <b>API-Schlüssel</b></td><td>Ein langes Passwort für Programme statt für Menschen.</td></tr>
    <tr><td><b>SMTP</b></td><td>Der Weg, über den Programme E-Mails verschicken, dein Mailanbieter nennt Server und Port dafür.</td></tr>
    <tr><td><b>HTTPS</b>, <b>Zertifikat</b></td><td>Verschlüsselte Verbindung (Schloss im Browser). Du brauchst sie für NFC direkt in der App, für Offline lesen und für den Zugriff von unterwegs ohne VPN.</td></tr>
    <tr><td><b>VPN</b></td><td>Ein sicherer „Tunnel“ von unterwegs ins Heimnetz, z. B. mit der FRITZ!Box oder Tailscale. Der einfachste Weg für unterwegs.</td></tr>
    <tr><td><b>DynDNS</b></td><td>Ein fester Name für deinen Internetanschluss, dessen Adresse sich ändert. Nur für HTTPS von unterwegs.</td></tr>
    <tr><td><b>DNS</b></td><td>Das „Telefonbuch“ des Netzes: Es übersetzt Namen wie <code>layerholm.meinname.de</code> in IP-Adressen.</td></tr>
    <tr><td><b>Reverse-Proxy</b></td><td>Ein Webserver, der Anfragen entgegennimmt und an Layerholm weiterreicht (z. B. Caddy, Nginx Proxy Manager), nötig für HTTPS und die Adresse ohne <code>:3000</code>.</td></tr>
    <tr><td><b>VLAN</b></td><td>Ein abgetrenntes Teilnetz im Heimnetz, z. B. nur für Smart-Home-Geräte.</td></tr>
    <tr><td><b>Admin</b></td><td>Wer Layerholm einrichtet und alle Einstellungen ändern darf.</td></tr>
  </table>

<!--{/section}-->

<!--{section .kap #e2}-->

## 4. Installation von Hand <span class="adv">für Fortgeschrittene</span>

<!--{.lead}-->
Am einfachsten ist Kapitel 2 (Windows-Setup, Proxmox-Skript oder ein Befehl auf dem Raspberry Pi). Hier der Weg Schritt für Schritt von Hand, für alle, die den Container selbst anlegen oder einen eigenen Linux-Rechner nehmen wollen.

<!--{div .tip tight}-->
**Proxmox in einem Befehl:** `bash proxmox-install.sh` in der Shell des Knotens legt den Container an und installiert alles (Kapitel 2, Weg B). Ohne Rückfragen, z. B. mit fester Nummer: `YES=1 CTID=110 bash proxmox-install.sh`; weitere Vorgaben: `CT_NAME`, `RAM`, `DISK`, `CORES`, `STORAGE`, `BRIDGE` und `WITH_PROXY=1` (Caddy dazu), `WITH_CLAMD=1` (Sofortscan für den Gast-Zugang, mehr Arbeitsspeicher).
<!--{/div}-->

### Container in Proxmox anlegen

<!--{div .together}-->

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Vorlage laden (einmalig):** links *local* › *CT-Vorlagen* › *Vorlagen* › `debian-12-standard` oder `debian-13-standard` › *Herunterladen*.
1. **CT erstellen** (oben rechts):

<table class="t">
    <tr><th style="width:30mm">Reiter</th><th>Einstellung</th></tr>
    <tr><td>Allgemein</td><td>Hostname z. B. <code>layerholm</code>, root-Passwort vergeben, „Unprivilegierter Container“ angehakt lassen</td></tr>
    <tr><td>Vorlage</td><td>die eben geladene Debian-Vorlage</td></tr>
    <tr><td>Festplatten</td><td>8 GB empfohlen (4 GB gehen, wenn das Archiv klein gehalten wird), <b>mit Modell-Bibliothek 20–50 GB</b>, je nach Sammlung</td></tr>
    <tr><td>CPU / Arbeitsspeicher</td><td>1 Kern · 2048 MB RAM · 512 MB Swap (ohne Virenscanner, also mit <code>NO_CLAMAV=1</code>, reichen 512 MB RAM)</td></tr>
    <tr><td>Netzwerk</td><td><code>vmbr0</code>, IPv4 <b>DHCP</b></td></tr>
  </table>

<!--{/div}-->

„Nach Erstellung starten“ anhaken › *Fertigstellen*. Unter *Optionen* „Beim Booten starten“ auf **Ja**. Die **CT-ID** merken (z. B. `102`).

<!--{div .tip tight}-->
**Feste IP:** Im Router dem Container immer dieselbe Adresse geben (FRITZ!Box: *Heimnetz › Netzwerk ›* Gerät bearbeiten › „Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen“). Dasselbe für die Drucker und Steckdosen.
<!--{/div}-->

### Paket kopieren und installieren

**1. Vom PC auf den Proxmox-Host kopieren.** Das Paket herunterladen (Kapitel 2, Kasten „Woher bekomme ich Layerholm?“) und z. B. nach `C:\Temp` legen. Dann am PC die *Eingabeaufforderung* oder *PowerShell* öffnen (Windows-Taste, „cmd“ bzw. „PowerShell“ tippen) und zuerst **in den Ordner wechseln, in dem die Datei liegt**. Sonst findet `scp` sie nicht:

```
cd C:\Temp
scp layerholm.tar.gz root@<PROXMOX-IP>:/root/
```

Beim ersten Mal fragt `scp`, ob du dem Rechner vertraust (`yes` eintippen), dann nach dem root-Passwort des **Proxmox-Hosts**. Liegt die Datei woanders, statt `C:\Temp` diesen Ordner nehmen, oder den ganzen Pfad angeben: `scp C:\Temp\layerholm.tar.gz root@<PROXMOX-IP>:/root/`.

**2. In den Container schieben.** In Proxmox den Knoten anklicken › *Shell* (die Datei liegt jetzt dort unter `/root`), `102` durch die eigene CT-ID ersetzen:

```
pct push 102 /root/layerholm.tar.gz /root/layerholm.tar.gz
pct enter 102
```

**3. Im Container** entpacken und installieren:

```
cd /root
tar -xzf layerholm.tar.gz
bash layerholm/install.sh
```

Das Skript installiert Node.js, Python und Samba (Netzlaufwerk), legt den Dienst `layerholm` an und startet ihn. Am Ende zeigt es:

- die **Adresse** der App, z. B. `http://layerholm.local:3000` oder `http://192.168.1.50:3000`,
- Adresse und Benutzer der **Netzwerkfreigabe** für Druckdateien (Kapitel 14 zeigt, wo das Passwort steht).

<!--{div .tip tight}-->
**Adresse ohne `:3000`?** Ein Webserver davor (Reverse-Proxy) gehört zum System, nicht zur App. Das Skript richtet ihn nur auf Wunsch ein: Starte es mit `WITH_PROXY=1 bash layerholm/install.sh`: Dann kommt **Caddy** dazu, die App ist unter `http://layerholm.local` erreichbar und HTTPS geht mit dem Helfer aus Kapitel 12. Ist Caddy schon eingerichtet, bleibt er bei Updates bestehen; `NO_PROXY=1` schaltet ihn ab. Ein vorhandener Reverse-Proxy auf einem anderen Gerät geht genauso, Kapitel 11.
<!--{/div}-->

<!--{div .tip tight}-->
**Ohne Proxmox:** Auf jedem Debian-, Ubuntu- oder Raspberry-Pi-OS-Rechner (64 Bit) geht es genauso: Paket kopieren, entpacken, `sudo bash layerholm/install.sh`. Docker, Home Assistant und Windows: nächstes Kapitel.
<!--{/div}-->

**Wieder entfernen (Linux, Proxmox):** `bash layerholm/install.sh --remove` löscht Dienste, Programm und Daten und fragt vorher nach; mit `--keep-data` bleiben die Daten liegen. Systempakete lässt das Skript stehen. Am Ende nennt es die Reste mit dem Befehl, der sie entfernt: Der Dienst `avahi-daemon` und, falls eingeschaltet, `clamav-freshclam` laufen weiter (`systemctl disable --now clamav-freshclam avahi-daemon.socket avahi-daemon`), und die Paketquelle für Node.js bleibt (`rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/preferences.d/nodejs /etc/apt/preferences.d/nsolid /usr/share/keyrings/nodesource.gpg && apt-get update`).

<!--{.small style="color:var(--muted)"}-->
Ordner, Dienst und Benutzer heißen `layerholm`. Programm: `/opt/layerholm`, Daten: `/var/lib/layerholm`, Einstellungen des Dienstes: `/etc/default/layerholm`.

<!--{/section}-->

<!--{section .kap #e2b}-->

## 5. Ohne Proxmox: Raspberry Pi, Docker und NAS, Home Assistant, Windows <span class="adv">für Fortgeschrittene</span>

<!--{.lead}-->
Proxmox ist der bequemste Weg. Layerholm braucht einen Rechner, der im Heimnetz durchläuft. Welcher, ist egal.

<table class="t">
    <tr><th style="width:42mm">Du hast …</th><th>So geht’s</th></tr>
    <tr><td><b>Raspberry Pi</b> 4 oder 5 (Pi 3 geht, ist aber knapp)</td><td>Raspberry Pi OS <b>64 Bit</b> installieren, Paket kopieren, <code>sudo bash layerholm/install.sh</code>, wie im Container (Kapitel 2, Weg C, noch ungetestet). Oder mit <b>Docker</b> wie unten; das Abbild läuft auch auf ARM 64 Bit.</td></tr>
    <tr><td>PC, Mini-PC oder VM mit <b>Debian/Ubuntu</b></td><td>Debian 12/13 oder Ubuntu 22.04/24.04, dann <code>sudo bash layerholm/install.sh</code>.</td></tr>
    <tr><td><b>NAS</b> (Synology, QNAP, Unraid, TrueNAS) oder einen Rechner mit <b>Docker</b></td><td>Docker Compose mit dem mitgelieferten <code>docker-compose.yml</code> (unten).</td></tr>
    <tr><td><b>Home Assistant OS</b></td><td>Als Add-on (unten).</td></tr>
    <tr><td><b>Windows</b></td><td><code>Layerholm-Setup.exe</code> (Kapitel 2, Weg A), läuft als Dienst mit dem PC. Ohne Installation zum Ausprobieren: <code>start-windows.cmd</code> (unten).</td></tr>
  </table>

### Raspberry Pi, Debian, Ubuntu, Besonderheiten

- Ein 32-Bit-System bricht das Skript mit Hinweis ab, Node.js 24 gibt es nur für 64 Bit. Nimm deshalb Raspberry Pi OS (64-bit).
- Die App ist unter `http://<Name>.local:3000` bzw. `http://<IP>:3000` erreichbar. Mit `sudo WITH_PROXY=1 bash layerholm/install.sh` kommt Caddy dazu (Adresse ohne `:3000`), aber nur, wenn Port 80 frei ist; läuft dort schon etwas (z. B. Pi-hole), bleibt es bei Port 3000.
- Ohne Netzwerkfreigabe: `sudo NO_SAMBA=1 bash layerholm/install.sh` · ohne Virenscanner: `NO_CLAMAV=1` · vorhandenen Caddy nicht weiter nutzen: `NO_PROXY=1`.
- Das Skript installiert **ClamAV**. Gebraucht wird es nur für hochgeladene Dateien von Gästen (Druckwünsche). Die Virensignaturen (rund 300 MB) lädt ClamAV erst, wenn der Gast-Zugang an ist, und hält sie dann aktuell. Nutzt du Druckwünsche ohne Gast-Zugang, schaltest du den Download selbst ein: `sudo systemctl enable --now clamav-freshclam`. Das Alter der Signaturen steht unter *Mehr › Status & Updates*.

### Docker und NAS (Synology, QNAP, Unraid, TrueNAS, Raspberry Pi, Docker Desktop)

Die fertige `docker-compose.yml` liegt im Ordner `layerholm` des Pakets und im Repository unter `layerholm/docker-compose.yml`. Sie geht aus beiden Quellen. Englische Kommentare darin erklären jede Zeile. Es gibt zwei Wege zum Abbild (Grundlage `node:24-alpine`, für Intel/AMD und ARM 64 Bit). **Weg 1, fertiges Abbild:** `docker compose pull` holt `ghcr.io/layerholm/layerholm` aus GitHub, `docker compose up -d` startet es. Meldet Docker, dass du keinen Zugriff hast, ist das Paket noch privat. Dann melde dich einmal mit `docker login ghcr.io` an (Benutzer: dein GitHub-Name, Passwort: ein Token mit dem Recht `read:packages`). Das Laden des fertigen Abbilds ist noch nicht geprüft. **Weg 2, selbst bauen:** `docker compose up -d --build` baut es aus dem Ordner `layerholm`, das dauert beim ersten Mal einige Minuten. Selbst gebaute Abbilder sind auf Debian 12 geprüft. **Podman** statt Docker geht genauso.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Hol dir den Ordner. Entweder entpackst du `layerholm.tar.gz` am PC und kopierst den Ordner `layerholm` auf das Gerät, auf einem NAS z. B. in die Freigabe `docker` (Synology: `/volume1/docker/layerholm`). Oder du klonst das Repository mit `git clone <Adresse>` und gehst mit `cd <Repository-Ordner>/layerholm` hinein. Im Klon und im Paket baust du im Ordner `layerholm`; dort liegt auch der Gast-Zugang.
1. **Datenordner:** In der Zeile `./data:/data` steht rechts der Pfad im Container. Er heißt immer `/data`. Links steht der Ordner auf dem Gerät, den du frei wählst (Unraid: `/mnt/user/appdata/layerholm`). Schreibst du rechts etwas anderes, etwa `/daten`, liegen deine Daten im Container und gehen beim Neuanlegen verloren. Layerholm warnt dann im Startprotokoll und unter *Einstellungen › Speicherplatz*. Die Warnung schaltest du mit `DATA_FOLDER_WARNING=0` ab.
1. **Benutzer festlegen:** In der `docker-compose.yml` bei `PUID`/`PGID` die Nummern des Benutzers eintragen, dem der Ordner gehört (Synology meist `1026`/`100`, sonst oft `1000`/`1000`; anzeigen mit `id` in der Konsole).
1. **Port:** Ist 3000 auf dem Gerät schon belegt, bei `ports` die linke Zahl ändern, z. B. `"3080:3000"`.
1. **Starten:** je nach Gerät: <table class="t"> <tr><th style="width:36mm">Gerät</th><th>So geht’s</th></tr> <tr><td><b>Synology</b></td><td><i>Container Manager › Projekt › Erstellen</i>: Name <code>layerholm</code>, Pfad = der Ordner von oben, „Vorhandene docker-compose.yml verwenden“ › Weiter › Fertig. Im Ordner muss der Datenordner <code>data</code> liegen (ist im Paket dabei; hast du schon einen Ordner <code>daten</code>, trage in der Datei <code>./daten:/data</code> ein). Fehlt er, ihn vorher in der <i>File Station</i> anlegen. Sonst bricht Synology mit „Bind mount failed … does not exist“ ab. <code>PUID</code>/<code>PGID</code> in der Datei auf deinen Benutzer stellen (meist 1026/100).</td></tr> <tr><td><b>QNAP</b></td><td><i>Container Station › Anwendungen › Erstellen</i>, Inhalt der <code>docker-compose.yml</code> einfügen; den Pfad <code>./data</code> dabei auf einen festen Ordner ändern (z. B. <code>/share/Container/layerholm/data</code>; liegen deine Daten schon in einem Ordner <code>daten</code>, nimm diesen).</td></tr> <tr><td><b>Unraid</b></td><td>Am einfachsten: Plugin <i>Compose Manager</i> › <i>Add new stack</i>, Datei einfügen bzw. auf den Ordner zeigen, <i>Compose Up</i>. Von Hand ohne Plugin: In der Unraid-Konsole im Ordner <code>layerholm</code> einmal <code>docker compose build</code> ausführen. Dann <i>Docker › Container hinzufügen</i>: Repository <code>ghcr.io/layerholm/layerholm:latest</code>, Port Host 3000 auf Container 3000, Pfad Container <code>/data</code> auf Host <code>/mnt/user/appdata/layerholm</code>. Nimm nicht <code>/daten</code>. Eine fertige Vorlage liegt im Paket: <code>unraid-template.xml</code> nach <code>/boot/config/plugins/dockerMan/templates-user/</code> kopieren, dann <i>Docker › Container hinzufügen</i> und die Vorlage <i>Layerholm</i> wählen (Port, Datenordner, Zeitzone, <code>PUID</code> 99 und <code>PGID</code> 100 sind ausgefüllt). Nicht auf echtem Unraid geprüft.</td></tr> <tr><td><b>TrueNAS SCALE</b></td><td><i>Apps › Discover Apps › ⋮ › Install via YAML</i> (bzw. <i>Custom App</i>), Inhalt einfügen; für <code>./data</code> einen Ordner im eigenen Datensatz angeben.</td></tr> <tr><td><b>Raspberry Pi, Linux, Docker Desktop</b></td><td>Im Ordner <code>layerholm</code>: <code>docker compose up -d --build</code> (Podman: <code>podman compose up -d --build</code>).</td></tr> </table> Beim ersten Mal wird das Abbild gebaut, das dauert einige Minuten.
1. `docker compose logs layerholm` zeigt die Zeile „Einrichtungscode für das erste Konto“. Dann im Browser `http://<IP des Geräts>:3000` (bzw. der eigene Port) öffnen, Code eingeben, Admin-Konto anlegen.

- Alle Daten liegen im Ordner `data` neben der `docker-compose.yml` (bei einer älteren Installation `daten`), im Container unter `/data`. Sichere diesen Ordner (z. B. mit Hyper Backup auf der Synology).
- Druckdateien: Den Ordner `data/printfiles` über das NAS freigeben, oder in der `docker-compose.yml` einen vorhandenen Freigabe-Ordner einhängen. Eine eigene Samba-Freigabe gibt es im Container nicht.
- **Bambu-Drucker automatisch finden:** Die Drucker melden sich per Rundruf, der im normalen Docker-Netz nicht ankommt. Drucker-IP und Seriennummer von Hand eintragen geht immer. Für die automatische Suche in der `docker-compose.yml` `network_mode: host` einschalten und den Block `ports` entfernen; einen anderen Port als 3000 dann über `PORT` bei `environment` setzen.
- **Läuft er?** `docker compose ps` zeigt bei Layerholm `healthy`. Das Abbild fragt dafür alle 60 Sekunden die Adresse `/health` ab. Zeigt es `unhealthy`, steht der Grund in `docker compose logs layerholm`. Mit `docker compose up -d --wait` wartet Compose beim Start, bis es `healthy` ist.
- **HTTPS mit Caddy (Beispiel):** Im Paket liegen `docker-compose.https.yml` und `Caddyfile.example`. `Caddyfile.example` als `Caddyfile` kopieren, den Namen darin anpassen und mit `docker compose -f docker-compose.yml -f docker-compose.https.yml up -d` starten. Caddy bekommt im Docker-Netz die feste Adresse `172.28.0.2`; trage sie in Layerholm als Reverse-Proxy ein (Kapitel 11). Das Beispiel ist fürs Heimnetz und fürs VPN. Caddy macht dafür sein eigenes Zertifikat, der Browser warnt einmal. Öffne am Router keinen Port. Nicht an einem echten NAS geprüft.
- **Reverse-Proxy des NAS** (z. B. Synology *Anmeldeportal › Erweitert › Reverse Proxy*, Nginx Proxy Manager, Traefik) davor ist kein Problem. Seine Adresse muss aber in Layerholm stehen, sonst weist die App Zugriffe von außen ab (Kapitel 11, „Reverse-Proxy auf einem anderen Gerät“). Bei einem Proxy auf dem NAS selbst ist das meist eine Adresse aus dem Docker-Netz (z. B. `172.18.0.1`); die Einstellungsseite zeigt sie an.
- Update: mit fertigem Abbild `docker compose pull && docker compose up -d`. Beim Selbstbauen das neue Paket neben den alten Ordner kopieren, `tar -xzf layerholm.tar.gz && cd layerholm && docker compose up -d --build`. Der Datenordner bleibt in beiden Fällen. Hast du schon einen Ordner `daten`, behalte ihn: Trage in der neuen `docker-compose.yml` die Zeile `./daten:/data` ein (statt `./data:/data`). Du musst nichts umbenennen. Siehe Kapitel 19.
- **Zeitzone:** Stell sie in der App ein, unter *Einstellungen › Zeitzone*. Sie gilt sofort und bleibt bei Updates erhalten. Wählst du nichts, gilt `TZ_DISPLAY` aus der Compose-Datei, sonst `Europe/Berlin`. Die Zeitzone des Hosts ist dafür egal.
- Virenscanner: Das Abbild enthält ClamAV. Sind die Druckwünsche eingeschaltet, lädt Layerholm die Signaturen selbst nach `data/clamav` (rund 300 MB, alle 12 Stunden aktualisiert).

<!--{div .tip .warn tight}-->
**Von außen nur per VPN. Gib Port 3000 nie ins Internet frei.** Bei Docker leitet oft ein Portproxy die Verbindungen in den Container weiter (Docker Desktop, teils auch das NAS). Dann kommt **jeder** Zugriff scheinbar von der Docker-Gateway-Adresse (z. B. `172.17.0.1`), Layerholm hält ihn für „zu Hause“ und kann Zugriffe von außen nicht erkennen und nicht gesondert schützen (Zwei-Faktor-Pflicht, Sperre von außen). Von unterwegs kommst du deshalb nur per **VPN** ins Heimnetz an die App (Kapitel 11). Nur ein Reverse-Proxy, der die Adresse des Besuchers mitschickt, verrät ihr den Zugriff von außen. Gäste kommen über den Gast-Zugang (Kapitel 10).
<!--{/div}-->

### Home Assistant (Add-on)

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Weg 1, über die Repository-Adresse:** *Einstellungen › Apps › App installieren › ⋮ › Repositories* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store › ⋮ › Repositories*), die Adresse `https://github.com/layerholm/layerholm` eintragen. Kürzer: [In Home Assistant hinzufügen](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Flayerholm%2Flayerholm) trägt die Adresse für dich ein (an keinem echten Gerät geprüft). **Layerholm** erscheint im Store. Installieren, starten. Home Assistant holt dabei das fertige Abbild und baut nichts. Dieser Weg lief in einer Test-VM (Intel/AMD), auf ARM ist er ungeprüft.
1. **Weg 2, aus dem Paket:** `layerholm-ha-addon.tar.gz` herunterladen (Kapitel 2), entpacken, den Ordner `layerholm` in den Home-Assistant-Ordner `addons` (auf Home Assistant OS ist das `/addons/local`) kopieren (z. B. mit dem Samba-Add-on: `\\<HA-IP>\addons`). Dann *Einstellungen › Apps › App installieren › ⋮ › Nach Updates suchen* (ältere Fassungen: *Einstellungen › Add-ons › Add-on-Store*), unter „Lokale Add-ons“ erscheint **Layerholm**. Installieren (baut einige Minuten), starten.
1. Den **Einrichtungscode** liest du auf der Add-on-Seite im Reiter *Protokoll* (Zeile „Einrichtungscode für das erste Konto“).
1. *Web-Oberfläche öffnen* bzw. `http://<HA-IP>:3000`.

Deine Daten liegen im Add-on und sind in jeder Home-Assistant-Sicherung. Nicht dabei sind die eigenen Sicherungen der App, die Virensignaturen und die Daten des Gast-Zugangs. Druckdateien liegen unter `share/layerholm` (mit dem Samba-Add-on als Netzlaufwerk). Layerholm nutzt die Seitenleiste von Home Assistant nicht, es läuft unter eigenem Port. **Kein Token nötig:** Für Steckdosen, PV-Anlage, Hygrometer und Sensoren nutzt das Add-on den Zugang zu Home Assistant von selbst; Adresse und Token in Layerholm bleiben leer (Kapitel 16 und 17).

**Zeitzone im Add-on:** Stell sie in der App ein, unter *Einstellungen › Zeitzone*. Ohne Wahl in der App und ohne `TZ_DISPLAY` gilt die Zone des Supervisors (`TZ` im Container). Tagesdatum, Nachtsicherung und alle Datumsangaben in der Datenbank folgen der Zone, die die Einstellungsseite bei *Automatisch* nennt.

**HTTPS im Add-on** (fürs Heimnetz, zum Beispiel für NFC und Offline lesen): Port 443 nutzt Home Assistant oft selbst. Layerholm bringt deshalb eigenes HTTPS mit, auf der Add-on-Seite unter *Konfiguration* „https“ einschalten (Zertifikat und Schlüssel aus dem Home-Assistant-Ordner `ssl`, wie beim Let's-Encrypt- oder DuckDNS-Add-on: `fullchain.pem`, `privkey.pem`) und unter *Netzwerk* beim Port 8443 eine Nummer eintragen. **Gib am Router weder Port 3000 noch 8443 frei.** Im Add-on erkennt die App Zugriffe von außen nicht sicher, deshalb kommst du von unterwegs nur per VPN an die App (Kapitel 11).

### Windows mit dem Setup (empfohlen)

- `Layerholm-Setup.exe` installiert nach `C:\Program Files\Layerholm` und bringt seine eigene Node.js-Laufzeit mit, nichts extra installieren. Der Dienst läuft mit eingeschränkten Rechten (als *LocalService*), nicht als Administrator. Bei einem Update hebt das Setup die bisherige Fassung als `app.old` auf. So kannst du zurück.
- Layerholm läuft als **Windows-Dienst „Layerholm“** (startet mit dem PC, auch ohne Anmeldung; bei einem Absturz startet Windows es neu). Ansehen: Windows-Taste › „Dienste“.
- Daten standardmäßig unter `C:\ProgramData\Layerholm` (beim Setup änderbar; nur lokale Laufwerke, ein Netzlaufwerk `Z:\` sieht der Dienst nicht).
- Das Setup prüft die Ordner. Ein ganzes Laufwerk oder einen Ordner mit anderen Dateien nimmt es nicht als Datenordner. Liegen im gewählten Programmordner fremde Dateien, die andere Benutzer ändern dürfen, installiert es nicht dorthin. Findet es vor der ersten Installation einen Datenordner, den kein Administrator angelegt hat, benennt es ihn um (Endung `.fremd-` mit Datum) und sagt dir, wo er liegt.
- Auf der Seite **„HTTPS“** (ab Werk aus) richtest du HTTPS mit eigenem Zertifikat ein. Du kannst das auch später in der App unter *Einstellungen › Konto & Benutzer › HTTPS* tun. Still geht das mit `/HTTPS=on` oder `/HTTPS=off`, `/HTTPSPORT=8443`, `/TLSCERT="C:\Pfad\fullchain.pem"` und `/TLSKEY="C:\Pfad\privkey.pem"`.
- Für stille Installationen gibt es `/DATA="D:\Ordner"` für den Datenordner und `/ACCESS=` für den Zugriff darauf: `library` (nur Administratoren, Bibliothek und Druckordner für alle), `locked` (auch diese beiden nur Administratoren) oder `open` (alle Benutzer dürfen lesen).
- Auf der Setup-Seite **„Erreichbar“** wählst du: *Auf diesem PC und im Heimnetz* (wie bisher) oder *Nur auf diesem PC*. Bei „Nur auf diesem PC“ kommt nur der Browser an diesem Rechner an Layerholm heran. Handy und Tablet bleiben draußen, und das Setup öffnet keine Firewall-Regel. Ein Update behält deine Wahl. Für stille Installationen gibt es `/LISTEN=local` und `/LISTEN=network`. Änderst du die Wahl im Setup oder gibst `/LISTEN=…` an, ersetzt das die Einstellung aus der App. Ein Update ohne Änderung lässt sie stehen.
- Später stellst du es in der App um: *Einstellungen › Konto & Benutzer › Erreichbar* (nur Administratoren). Danach startest du den Dienst neu (*Dienste › Layerholm › Neu starten*). Der Weg zurück ins Heimnetz geht unter Windows nur über das Setup, denn nur das Setup darf die Firewall öffnen. Starte es noch einmal und wähle „Auf diesem PC und im Heimnetz“. Der Gast-Zugang (Port 3100) hat eine eigene Firewall-Regel und bleibt in beiden Fällen im Heimnetz erreichbar.
- Bei „Auf diesem PC und im Heimnetz“ wird die Windows-Firewall nur für das **private Heimnetz** geöffnet (Port der App und die Druckersuche). Steht dein Netzwerk auf **„Öffentlich“**, erreicht das Handy die App trotzdem nicht: Das Setup weist am Ende darauf hin; stelle unter *Einstellungen › Netzwerk und Internet* bei deiner Verbindung das Netzwerkprofil auf *Privates Netzwerk*.
- **Update:** neues `Layerholm-Setup.exe` erneut ausführen, Daten und Einstellungen bleiben erhalten.
- **Wieder entfernen:** *Einstellungen › Apps › Installierte Apps › Layerholm › Deinstallieren* (oder Systemsteuerung › Programme und Features). Das stoppt und entfernt den Dienst, löscht die Firewall-Regeln „Layerholm (Heimnetz)“, „Layerholm (HTTPS Heimnetz)“ und „Layerholm (Druckersuche)“ (mit Gast-Zugang auch dessen Regel) und entfernt `C:\Program Files\Layerholm` samt Logs und Startmenü-Einträgen. Der **Datenordner bleibt** absichtlich liegen und wird bei einer neuen Installation wieder benutzt. Restlos: danach den Datenordner (Standard `C:\ProgramData\Layerholm`) von Hand löschen. Mit eingerichtetem Gast-Zugang bleibt auch `C:\ProgramData\Layerholm-Gateway` liegen (Gästedaten). Löschen: PowerShell als Administrator, `Remove-Item -Recurse -Force 'C:\ProgramData\Layerholm-Gateway'`. Willst du die Daten woanders weiter nutzen, lade vorher das Umzugspaket herunter (Kapitel 19).
- Protokoll des Dienstes: `C:\Program Files\Layerholm\logs`.
- **Zeitzone:** Stell sie in der App ein, unter *Einstellungen › Zeitzone*. Sie gilt sofort und bleibt bei einem Update erhalten. Die App richtet sich nicht nach der Zeitzone von Windows. Wählst du nichts, gilt `Europe/Berlin`. Ein Eintrag `TZ_DISPLAY` in `layerholm-service.xml` geht bei einem Update verloren, weil das Setup die Datei neu schreibt. Nimm darum die Einstellung in der App.

### Windows ohne Installation zum Ausprobieren (start-windows.cmd)

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Node.js** (die Laufzeitumgebung) braucht Layerholm ab Version 24. Fehlt es oder ist es zu alt, fragt `start-windows.cmd` beim Start und installiert es auf „Ja“ selbst mit winget. Von Hand geht es in PowerShell mit `winget install OpenJS.NodeJS.LTS` (danach das Fenster neu öffnen) oder mit der LTS-Version von nodejs.org.
1. Paket entpacken (z. B. nach `C:\Layerholm`), im Ordner `layerholm` auf `start-windows.cmd` doppelklicken.
1. Beim ersten Start öffnet sich **„Layerholm einrichten“**: Datenordner und Ordner der Modell-Bibliothek wählen (gern auf einem anderen Laufwerk, z. B. `D:\Layerholm` und `E:\Modelle`), Port und Autostart. Ist ein gewählter Ordner nicht leer, legt Layerholm darin einen Unterordner an. Mit dem Häkchen **„Windows-Firewall für das Heimnetz öffnen“** legt Layerholm eine Regel an (nur private Netzwerke; Windows fragt einmal nach Administratorrechten). Dann erreicht auch das Handy die App. Optional **HTTPS** mit Port, Zertifikat und Schlüssel (PEM) für den Zugriff von außen. Danach öffnet der Browser `http://localhost:3000`.
1. Modelle in den Bibliotheksordner kopieren (auch in Unterordner wie `Werkstatt`), die App holt sie innerhalb einer Minute und markiert sie als **NEU**. Die Ordner mit Nummern (1, 2, 3 …) darin verwaltet die App selbst.
1. Fragt die Windows-Firewall, für *private Netzwerke* zulassen. Sonst erreicht das Handy die App nicht.

Ohne Änderung liegen die Daten unter `%LOCALAPPDATA%\Layerholm`. Die Auswahl steht in `installation.json` im Programmordner; ändern mit `start-windows.cmd -Setup` (früher `-Einrichten`, der alte Name gilt weiter) (vorhandene Daten werden dabei nicht verschoben, zum Verschieben das Umzugspaket nutzen). Autostart auch ohne Fenster: `start-windows.cmd -Autostart` (entfernen mit `-NoAutostart`, früher `-KeinAutostart`). Die App läuft nur, solange der PC an ist, für den Dauerbetrieb ist ein kleiner Server, Raspberry Pi oder NAS besser. Die Netzwerkfreigabe fehlt; den Ordner `printfiles` im Datenordner gibst du bei Bedarf in Windows selbst frei (bei einer älteren Installation heißt er `druckdateien`).

**Wieder entfernen:** im Ordner `layerholm` auf `uninstall-windows.cmd` doppelklicken. Es zeigt, wo Programm, Daten und Bibliothek liegen, fragt nach, beendet Layerholm, entfernt den Autostart und löscht Daten-, Bibliotheks- und Programmordner (fremde Dateien in einem gewählten Ordner bleiben; liegt die Bibliothek in einem Ordner mit eigenem Namen außerhalb des Datenordners, bleiben auch die Modelle darin liegen und du löschst sie selbst); auf Wunsch auch Node.js. Daten behalten: `uninstall-windows.cmd -KeepData` (früher `-DatenBehalten`, der alte Name gilt weiter) oder vorher das Umzugspaket herunterladen (Kapitel 19).

<!--{/section}-->

<!--{section .kap #e3}-->

## 6. Erster Start und Benutzer

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-login.jpg" alt="Bildschirmfoto (PC): Anmeldung" style="object-view-box: inset(11% 22% 12% 22%)"><figcaption><span class="chip">PC</span>Anmeldung</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-login.jpg" alt="Bildschirmfoto (Handy): Anmeldung"><figcaption><span class="chip m">Handy</span>Anmeldung</figcaption></figure>

<!--{/div}-->

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Adresse im Browser öffnen. Beim ersten Aufruf fragt Layerholm zuerst nach dem **Einrichtungscode** (Windows: Startmenü *Layerholm Einrichtungscode*; Linux und Proxmox: Ende der Installation, später `cat /var/lib/layerholm/setup-code.txt`; Docker: `docker logs`; Home Assistant: Reiter *Protokoll*). Danach legst du das **Admin-Konto** an (Name und Passwort, mindestens 8 Zeichen). Der Code gilt auch für *Daten einspielen* und die Sicherungen vom NAS. Nach dem ersten Konto löscht Layerholm ihn. Willst du ohne Code einrichten, etwa bei einer automatischen Einrichtung, setzt du `LAYERHOLM_SETUP_CODE=0`. **Schon Daten aus einer anderen Installation** (z. B. vom Ausprobieren)? Dann wähle stattdessen *Daten einspielen*, siehe Kapitel 19 „Umziehen“.
1. Der **Einrichtungsassistent** fragt zuerst: **„Druckst du auch für andere?“** Zur Wahl stehen *Nur für mich* (vorausgewählt), *Für Freunde und Bekannte* oder *Ich verkaufe*. Die Antwort schaltet die passenden Funktionen auf einmal (Handbuch, Kapitel 3). Bei *Ich verkaufe* fragt die App nach deinem Steuersatz (19 %, 7 %, Kleinunternehmer oder eigener Satz; ohne Antwort geht es nicht weiter, im Zweifel fragst du deine Steuerberatung) und danach, ob du Rechnungen und Mahnungen erst testen willst (Handbuch, Kapitel 16). Danach folgen **Drucker verbinden** (im Netz suchen oder von Hand eintragen), **Aufs Handy holen** (QR-Code), **Sicherung** (die Daten sichert die App jede Nacht; auf Wunsch legst du hier ein Passwort für verschlüsselte Sicherungen fest) und **Erste Rolle**; dort schaltest du auch die Suche nach neuen Versionen ein oder aus, und mit *Beispieldaten laden* füllt die App alles mit erfundenen Beispielen. Beendest du den Assistenten, trägst du den Drucker in den Einstellungen ein. Die leere Lagerseite zeigt „+ Erste Rolle anlegen“, den Lagerort legst du im Formular mit „+ Neuer Lagerort …“ an. Alles lässt sich später unter <span class="ui">Einstellungen › Drucken für andere</span> und <span class="ui">Einstellungen › Funktionen</span> ändern.
1. Weitere Personen: <span class="ui">Einstellungen › Konto &amp; Benutzer › + Benutzer anlegen</span> mit Rolle **Admin**, **Werkstatt** oder **Nur ansehen**. Gäste haben kein Konto in der App; sie laufen über den Gast-Zugang (Kapitel 10). *Nur ansehen* bekommt keine Drucker-Adressen, Seriennummern oder Kamera-Adressen zu sehen.
1. Nach **fünf falschen Passwörtern** wartet die Anmeldung (erst 1 Minute, dann doppelt so lang, höchstens 60 Minuten); im Heimnetz zählt das je Konto und Adresse, damit ein Fehlversuch nicht alle aussperrt.
1. **Zwei-Faktor-Anmeldung** (empfohlen für Admins; Pflicht für jedes Konto, das von unterwegs hereinsoll, Ausnahme: Gäste mit strenger Passwort-Richtlinie, Kapitel 10): <span class="ui">Einstellungen › Konto &amp; Benutzer › Zwei-Faktor-Anmeldung › Einrichten</span>, QR-Code mit einer Authenticator-App scannen (Google/Microsoft Authenticator, Aegis, 1Password …), Code eintragen, die 10 **Ersatzcodes** aufschreiben. Danach fragt die Anmeldung nach dem 6-stelligen Code.

Jedes Gerät bleibt nach der Anmeldung ein Jahr angemeldet. Änderst du dein Passwort, werden deine anderen Geräte abgemeldet. Ein Admin kann jedem Benutzer ein neues Passwort geben. Passwort vergessen: Kapitel 21, „Notfälle: Zugang verloren“.

<!--{div .tip tight}-->
**Funktionen abschalten:** <span class="ui">Einstellungen › Funktionen</span>. Was du dort abschaltest, verschwindet aus Menüs und Einstellungen und ist auch nicht mehr aufrufbar; die Daten bleiben. Die Liste ist in aufklappbare Bereiche gegliedert, oben hilft ein Suchfeld. Anfangs **aus** sind z. B. *Modell-Bibliothek*, *Home Assistant* und *Spoolman-Schnittstelle*, an z. B. Wartung, Warteschlange mit Zeitplan, Trocknungsprotokoll, Leerspulen, Jahresrückblick und Import. Funktionen mit eigenen Einstellungen (z. B. Zeitraffer, Ruhezeiten, Zusatzkamera) haben einen Link „einstellen“, der direkt zum passenden Abschnitt springt.
<!--{/div}-->

### Wenn Layerholm nicht startet

Das Protokoll nennt den Grund in einem Satz:

- **Port belegt, Adresse fehlt, Port nicht erlaubt:** Beende das andere Programm oder stelle mit `PORT` oder `HOST` etwas anderes ein. Layerholm versucht es noch fünfmal und beendet sich dann. Der Dienst startet es neu.
- **„läuft schon mit dem Datenordner“:** Pro Datenordner läuft ein Layerholm. Benutze das laufende Programm oder beende es. Nach einem Absturz oder Stromausfall startet es von selbst wieder.
- **„nicht beschreibbar“:** Gib dem Benutzer, unter dem Layerholm läuft, das Schreibrecht für den genannten Ordner.

<!--{/section}-->

<!--{section .kap #e5}-->

## 7. Drucker verbinden

<!--{.lead}-->
Layerholm liest jeden Drucker im Heimnetz mit: Status, AMS, Fortschritt, Temperaturen und Kamera. Beim Start holt die App außerdem die Druckdatei, um Filament und Zeit automatisch zu buchen. Bambu Lab wird direkt angebunden, andere Hersteller über Klipper (Moonraker), OctoPrint, PrusaLink oder, in der Testphase, Creality K1/K2 ohne Root. Nur lesen kann die App Raise3D Pro2 sowie, als Beta und ungeprüft, Elegoo Centauri Carbon und Flashforge AD5M, AD5M Pro, AD5X. Gesteuert wird nur, wenn du die passende Funktion einschaltest.

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-set-printer.jpg" alt="Bildschirmfoto (PC): Einstellungen › Drucker &amp; AMS" style="object-view-box: inset(17% 1% 47% 0); max-height: 78mm"><figcaption><span class="chip">PC</span>Einstellungen › Drucker &amp; AMS</figcaption></figure>

<!--{/div}-->

### Am Drucker (Bambu Lab)

- **IP-Adresse**, **Seriennummer** und **LAN-Zugangscode** stehen am Display unter *Einstellungen › Netzwerk* bzw. *Gerät*. Im Router eine feste IP für den Drucker vergeben. Ohne feste IP kann die App den Drucker wiederfinden: Schalte unter *Einstellungen › Funktionen* *Bambu nach neuer IP wiederfinden* ein (ab Werk aus). ⚠ Nicht an echtem Gerät geprüft.
- Meldet die App später „**Drucker lehnt ab**“, obwohl der Code stimmt, sperrt die Firmware fremde Programme. Dann am Drucker den **LAN-Modus mit Entwicklermodus** einschalten. Achtung: Damit funktionieren Bambu-Cloud und Bambu Handy nicht mehr. Überlege dir das gut.
- Für Kamerabilder *LAN-Liveview* am Drucker einschalten. Außer A1, A1 mini, P1P und P1S brauchen alle Bambu-Modelle dafür `ffmpeg`: unter Linux einmalig `apt install -y ffmpeg`. Im Docker-Abbild und im Home-Assistant-Add-on ist es schon enthalten, das Windows-Setup bringt es nicht mit.

**Zugangscode finden**, je nach Modell:

| Modell | Weg am Display |
|---|---|
| X1, X1 Carbon, X1E | *Settings › Network › Access code* |
| H2D | *Setting › Setting › LAN only › Access Code* |
| alle anderen Bambu-Modelle | *Einstellungen › Netzwerk* (LAN-Zugangscode) |

Die Wege für X1 und H2D stehen so in Bambu Studio, an echten Druckern sind sie ungeprüft. Nach einem Update des Druckers kann der Menüpunkt woanders liegen.

### In der App

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. <span class="ui">Einstellungen › Drucker &amp; AMS › + Weiteren Drucker hinzufügen</span>. Der Abschnitt heißt nach deiner Mehrfarb-Einheit: Ohne Bambu-Drucker steht dort z. B. „Drucker &amp; Mehrfarb-Einheiten“.
1. Name (z. B. „P1S Keller“), **Typ / Schnittstelle** und Modell wählen.
1. Bambu Lab: **Im Netz suchen** tippen. Die App findet eingeschaltete Bambu-Drucker im Heimnetz und übernimmt IP, Seriennummer und Modell. Trage dann den **Zugangscode** vom Display ein und tippe auf *Speichern &amp; verbinden*. Nach wenigen Sekunden steht dort „verbunden“. (Findet die Suche nichts, z. B. bei Docker im Bridge-Netz, tippst du IP und Seriennummer vom Display ab.)
1. **Kosten dieses Druckers** aufklappen: Kaufpreis (€), in Betrieb, Lebensdauer (Druckstunden), Ø Leistung (Watt). Daraus rechnet die App Verschleiß und (ohne Mess-Steckdose) den Strom.
1. **Zertifikat merken:** Beim ersten Verbinden merkt sich die App das Zertifikat des Bambu-Druckers (je Adresse und Port); danach muss es stimmen. Ändern sich IP, Seriennummer oder Zugangscode, lernt sie es neu. Ein plötzlich anderes Zertifikat bei gleicher Adresse weist die App ab. Dann ist das Gerät getauscht oder jemand im Netz dazwischen.
1. Optionen: „Druckdatei beim Start vom Drucker holen“ (an lassen), „Druck beim Start automatisch buchen“, *Kamera testen*, *Rohdaten* (hilft bei neuen Modellen).
1. **Filamentweiche** (nur Bambu Lab mit zwei Düsen, z. B. H2D): Ohne Weiche hängt jedes AMS fest an einer Düse, mit Weiche kann jedes AMS beide beliefern. „Automatisch“ übernimmt, was der Drucker meldet (die H2-Serie meldet eine angeschlossene Weiche selbst), sonst erkennt die App sie, sobald eine Düse aus einem AMS der anderen Seite lädt, oder hier fest einstellen. Die Grafik unter *Drucker* zeichnet die Wege entsprechend; Drucker mit einer Düse haben keine Weiche. Die Ansicht *AMS* sortiert die Einheiten nach Düse: am PC links die linke und rechts die rechte Düse, auf dem Handy die Einheiten der rechten Düse oben.
1. **AMS legt die App selbst an:** Sobald ein Bambu-Drucker verbunden ist, meldet er seine AMS. Die App legt sie mit Typ und Fächern unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> beim jeweiligen Drucker an (Meldung „🧩 AMS erkannt“), auch die externe Spule. Kommt später ein AMS dazu, ergänzt die App es. Meldet der Drucker mehr externe Spulen oder beim großen AMS mehr Fächer, erhöht sie die Zahl der Fächer. Sie löscht und benennt nichts um. Dort kannst du Namen und Variante anpassen (z. B. „mit Sunlu-Haube“). Abschaltbar unter *Einstellungen › Funktionen › Mehrfarb-Einheit automatisch erkennen*.

<!--{div .tip tight}-->
**Mehrere Drucker:** Jeder bekommt seine eigene Karte, eigene Verbindung, Kosten und Wartung. Zubehör, Ersatzteile, Düsen und Druckplatten ordnest du unter *Ausgaben*, *Düsen & Hotends* bzw. *Druckplatten* mit „Gehört zu Drucker“ zu; je Drucker lässt sich eine Platte als „liegt gerade im Drucker“ markieren.
<!--{/div}-->

### Andere Hersteller

<table class="t split">
    <tr><th style="width:34mm">Typ / Schnittstelle</th><th>Adresse</th><th style="width:62mm">Zugang</th></tr>
    <tr><td><b>Klipper (Moonraker)</b><br><span class="small">Voron, Sovol, Creality K1 mit Klipper, Creality K2/K2 Plus/K2 Pro (mit CFS), alles mit Mainsail oder Fluidd</span></td><td>IP oder Name, ohne Port gilt <code>7125</code> (z. B. <code>192.168.1.60</code> oder <code>voron.local:7125</code>)</td><td>API-Key nur, wenn Moonraker einen verlangt (Heimnetz nicht unter <code>trusted_clients</code>). Key: <code>moonraker.conf</code> bzw. Mainsail › Einstellungen.</td></tr>
    <tr><td><b>OctoPrint</b></td><td>IP oder Name des OctoPi, z. B. <code>octopi.local</code>; mit https oder Unterpfad: ganze Adresse</td><td>API-Key: OctoPrint › Einstellungen › <i>Application Keys</i> (oder API).</td></tr>
    <tr><td><b>PrusaLink</b><br><span class="small">MK4/MK4S, XL, MINI, CORE One</span></td><td>IP des Druckers</td><td>Benutzer (meist <code>maker</code>) und Passwort: Display › Einstellungen › Netzwerk › PrusaLink. Ältere Firmware mit API-Key: Benutzer leer lassen, Key als Passwort.</td></tr>
    <tr><td><b>Raise3D Pro2 / Pro2 Plus</b> <span class="adv">nur lesen</span><br><span class="small">erst unter <i>Funktionen › Für Fortgeschrittene</i> einschalten</span></td><td>IP-Adresse des Druckers (Port 10800)</td><td>Am Drucker <i>Machine › Developer › Enable Remote Access API</i> einschalten; das <i>Access password</i> kommt als Code in die App. Noch an keinem echten Gerät geprüft.</td></tr>
    <tr><td><b>Elegoo Centauri Carbon</b> <span class="adv">Beta, nur lesen</span><br><span class="small">erst unter <i>Funktionen › Für Fortgeschrittene</i> einschalten</span></td><td>IP-Adresse des Druckers</td><td>Kein Zugang nötig. An keinem echten Gerät geprüft.</td></tr>
    <tr><td><b>Flashforge Adventurer 5M, 5M Pro, AD5X</b> <span class="adv">Beta, nur lesen</span><br><span class="small">erst unter <i>Funktionen › Für Fortgeschrittene</i> einschalten</span></td><td>IP-Adresse des Druckers (Port 8898)</td><td>Am Drucker „Nur LAN“ einschalten, dann sind Hersteller-App und Cloud aus. Seriennummer und Zugangscode in die App eintragen. An keinem echten Gerät geprüft.</td></tr>
    <tr><td><b>Creality K1 / K2 ohne Root</b> <span class="adv">Testphase</span><br><span class="small">Original-Firmware, erst unter <i>Funktionen</i> einschalten</span></td><td>Nur die IP-Adresse des Druckers</td><td>Kein Zugang nötig. Die App liest, was die Firmware auf Port 9999 sendet (wie Creality Print), und nur das. Die Druckdatei kann sie so nicht holen. Als Einzelbild in der App gibt es die Kamera nur bei der K1-Serie. Beim K2 zeigt <i>Kamera testen</i> den Knopf „Live-Bild öffnen“. Mit Root/Klipper lieber „Klipper (Moonraker)“. Noch nicht an einem echten Gerät geprüft. Rückmeldungen über <i>Mehr › Problem melden</i> helfen.</td></tr>
  </table>

- **Live:** Druck, Fortschritt, Restzeit, Schicht (Klipper), Düsen-, Bett- und, falls vorhanden, Bauraumtemperatur, Pausen und Ende. Kamera über *Kamera testen*, wenn am Drucker eine eingerichtet ist.
- **Automatisch buchen:** Beim Start holt die App die Druckdatei und behält davon nur die Slicer-Angaben (Druckzeit, Filament in Gramm/Meter, Material, Farbe, Vorschaubild). Erkannt werden PrusaSlicer, OrcaSlicer, SuperSlicer und Cura, auch binärer G-Code (`.bgcode`; G-Code sind die Fahrbefehle für den Drucker).
- **Spule am Drucker:** Drucker ohne AMS bekommen automatisch ein Fach „Spule am Drucker“ (unter <span class="ui">AMS</span>). Dort die Rolle einlegen, die gerade am Drucker hängt. Dann zeigt die Live-Ansicht ihre Farbe und die App bucht von genau dieser Rolle.
- Bei **OctoPrint** muss die Datei in OctoPrint liegen (hochgeladen), nicht nur auf der SD-Karte des Druckers. **PrusaLink** gibt die Datei nur während des Drucks heraus, „Druckdatei beim Start vom Drucker holen“ eingeschaltet lassen.
- **Mehrere Fächer** (Funktion „Mehrere Fächer bei Klipper &amp; Creality“, Standard aus): Happy Hare MMU, Toolchanger und Creality CFS erscheinen wie ein AMS (je 4 Fächer eine Einheit). Bei Toolchangern kennt Klipper das Material nicht, die Rollen in der App den Fächern zuordnen.
- **Statuslicht** (Funktion „Statuslicht (WLED)“, Standard aus): Eine WLED-Lampe im Heimnetz leuchtet rot bei Fehler oder Pause, blau beim Druck und grün, wenn er fertig ist. Die Adresse der Lampe trägst du unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> ein. ⚠ Nicht an echtem Gerät geprüft.
- **Snapmaker U1:** Wähle als Typ Klipper (Moonraker) und als Modell „Snapmaker U1“ (vier Werkzeugköpfe). Noch an keinem echten Gerät geprüft.
- **Zeitraffer** (Funktion, Standard aus): braucht `ffmpeg` (siehe oben) und Speicherplatz. Unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> stellst du im Abschnitt **Zeitraffer** ein, wie oft ein Bild entsteht und wie lange du die Videos aufhebst. Entsteht kein Video, bleiben die Bilder im Datenordner unter `timelapse`, und beim Zeitraffer in den Einstellungen steht der Grund.
- **Zusatzkamera** (Funktion „Zusatzkamera je Drucker“, Standard aus): Hängt eine eigene Kamera neben dem Drucker (Raspberry Pi, IP-Kamera), trägst du in der Druckerkarte ihre **Einzelbild-Adresse** ein, z. B. `http://192.168.1.70/?action=snapshot`. Sie ersetzt das Kamerabild dieses Druckers, auch in Telegram, beim Foto am Druckende und im Zeitraffer. Nur http/https, ohne Weiterleitungen, höchstens 10 MB. Eine Anmeldung der Form `name:passwort@` in der Adresse geht noch nicht. Nimmt deine Kamera Benutzer und Passwort im Pfad oder als Parameter an (z. B. `?user=…&password=…`), trag die Adresse so ein.
- **Hotends am Drucker erkennen (Bambu H2C)** (Funktion, Vorgabe an): Die App liest, welches Hotend in welcher Düse und in welchem Fach des Düsenwechslers steckt. Trägst du unter *Lager › Düsen & Hotends* die **Seriennummer** ein, ordnet sie Drucker, Platz und Fach selbst zu (Handbuch, Kapitel 7). Eingebaute Hotends zeigt auch <span class="ui">Einstellungen › Drucker &amp; AMS</span> im Abschnitt **Verbaute Hotends**.
- **Sensoren aus Home Assistant** (Funktion „Sensoren aus Home Assistant am Drucker“, ab Werk aus): bis zu vier Werte je Drucker, etwa die Raumtemperatur oder ob eine Tür offen ist. Die App liest nur. ⚠ Nicht mit einem echten Home Assistant geprüft.
- **Diagnose aufzeichnen** (nur Admins): In der Druckerkarte 1, 2 oder 5 Minuten lang aufzeichnen, was der Drucker meldet, nur lesen; Seriennummern, Codes, IP-Adressen, WLAN- und Gerätenamen macht die App unkenntlich. Du siehst die Datei vorher; gesendet wird nichts. Hilft bei neuen Modellen und Fehlermeldungen.

### Creality K2, K2 Plus, K2 Pro einrichten (mit CFS)

Die App liest den K2 über **Klipper (Moonraker)**. Du brauchst Moonraker im Heimnetz: Die Weboberfläche des Druckers (Mainsail oder Fluidd) muss sich im Browser öffnen lassen.

1. <span class="ui">Einstellungen › Drucker &amp; AMS</span>: Drucker anlegen. **Im Netz suchen** findet den K2 und füllt Adresse und Modell aus, wenn „K2“, „K2 Plus“ oder „K2 Pro“ im Namen steht. Sonst trägst du die Adresse selbst ein, z. B. `192.168.1.60`. Ohne Port gilt 7125.
1. Typ **Klipper (Moonraker)**, Modell **Creality K2 (mit CFS)**, **Creality K2 Plus (mit CFS)** oder **Creality K2 Pro (mit CFS)**. Verlangt Moonraker einen API-Key, trägst du ihn ein.
1. <span class="ui">Einstellungen › Funktionen</span>: **Mehrere Fächer bei Klipper &amp; Creality** einschalten (Standard aus). Das CFS erscheint danach unter <span class="ui">AMS</span>, je vier Fächer eine Einheit, mit Material und Farbe.
1. Lege die Rollen erst im Lager an und ordne sie dann den Fächern zu. Eine Rolle ohne Lagereintrag lässt sich keinem Fach zuordnen.

**Das liest die App:** Druck, Fortschritt (wie die Anzeige am Drucker), Restzeit (aus der geschätzten Druckzeit der Datei), Düsendurchmesser, Temperaturen, die CFS-Fächer mit Farbe, Material und Hersteller und das Fach, das gerade liefert. Beim Fachwechsel zeigt die App das letzte Fach weiter, bis der Drucker das neue meldet. Die Schichtzahl gibt die App so weiter, wie der Drucker sie meldet. Am K2 blieb sie in den Aufzeichnungen lange bei 1, nimm sie nicht als gesichert. **Das fehlt noch:** Restmengen aus dem CFS zeigt die App nicht. Unbekannte Materialcodes zeigt die App als „Unbekannt“. Die Rollen ordnest du selbst zu. Die App steuert den Drucker nicht.

**Abbuchung je Farbe:** Die Funktion „Creality: Verbrauch je Farbe abbuchen“ ist ab Werk an. Sie bucht beim Druckstart den Verbrauch je Farbe von der Rolle im passenden CFS-Fach ab. **Farbe n im Slicer muss dem CFS-Fach n entsprechen**; sonst bucht die App von der falschen Rolle. Ist ein Fach leer oder passt die Rolle nicht, bleibt der Druck unter „Druck erfassen“ stehen. Das Abbuchen: ⚠ Nicht an echtem Gerät geprüft.

<!--{div .tip .warn tight}-->
**Teilweise an einem echten K2 geprüft.** Fächer, Farben und aktives Fach folgen Aufzeichnungen eines echten K2 vom 12.12.2026 (ein CFS, vier Spulen PLA ohne Chip). **Ungeprüft:** mehrere CFS gleichzeitig, Original-Creality-Spulen mit Chip (Hersteller, Restlänge, weitere Materialcodes), die Einheit der Restlänge und die Schichtanzeige. Zeigt das CFS keine Fächer: Unter <span class="ui">Einstellungen › Drucker &amp; AMS</span> mit **Diagnose aufzeichnen** (nur Admins) aufzeichnen und die Datei über *Mehr › Problem melden* schicken.
<!--{/div}-->

<!--{div .tip tight}-->
Drucker, die die App nicht lesen kann (z. B. ältere Ender ohne Netzwerk, Anycubic mit Original-Firmware): Lager, Einkauf, Kosten und Auswertung funktionieren trotzdem; Drucke trägst du dann unter *Drucker › Druck erfassen* von Hand ein.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e6}-->

## 8. Lager einrichten

<!--{div .cols}-->

<!--{div}-->

### Lagerorte

<p><span class="ui">Einstellungen › Lager › Lagerorte</span>: Regale, Boxen, Schubladen anlegen. Ein Ort kann „in“ einem anderen liegen (z. B. Box 3 im Kallax) und eine Höchstzahl an Rollen haben.</p>
<p>Unter <span class="ui">Nur für</span> hakst du an, was dorthin gehört, auch eigene Arten über <i>+ Eigene Art …</i>. Neue Orte legst du aus einer <span class="ui">Vorlage</span> an und bringst sie mit <span class="ui">Reihenfolge ändern</span> in deine Ordnung. Für AMS und CFS brauchst du keinen Lagerort.</p>

### Fachschilder zuordnen

Fachschilder drucken unter <span class="ui">Lager › Werkzeuge ▾ › QR-Codes › Fächer</span> (Regal-Klemme `1-01`, Panda Station `P-1`, Stangen-Clip für runde Stangen `S-1`, Klemm-Clip für jede Kante `C-1`, flaches Schild `K-1`, eigenes Clip-Modell `E-1`, braucht eine ebene Fläche ab etwa 17 × 17 mm, mit Fachnummer etwa 25 × 25 mm). Dann bei jedem Lagerort *✎* › Feld „QR-Etiketten“ die Codes eintragen. Ein Schild gehört immer zu genau einem Ort. Der **Testdruck ohne QR-Code** (nur zum Anpassen der Passung, spart Material und Farbwechsel; 1, 2 oder 3 Punkte = Größe A eng, B mittel, C locker) kommt vor den echten Schildern; beim Stangen-Clip wählst du danach die Passung für die echten Schilder, den Durchmesser der Stange (4–40 mm) misst du vorher. Der Stangen-Clip ist noch nicht an einem echten Regal erprobt. Die Regal-Klemme (über eine oder zwei Streben) passt zum „Filament Rack System – Spool &amp; Filament Holder“ auf MakerWorld: <span class="link-inline">makerworld.com/de/models/1028236-filament-rack-system-spool-filament-holder#profileId-1010841</span>

### QR-Deckel

<p><span class="ui">Lager › Werkzeuge ▾ › QR-Codes › Rollen-Deckel</span>: Anzahl wählen, 3MF in Bambu Studio öffnen (Filament 1 Weiß, Filament 2 Schwarz, Code-Seite aufs Bett). Rollen, die heiß getrocknet werden (ASA, PC …), bekommen hitzefeste Deckel ab Nr. 901, in ASA/PC drucken. <b>Großspulen:</b> im Dialog das Nabenloch wählen, Ø 55 (1 kg, Polymaker 3 kg), Ø 63 (Sunlu 3 kg), Ø 52 (z. B. Atomic, Essentium), Ø 32 (5-kg-Spulen, z. B. Polymaker) oder eigenes Maß; im Zweifel nachmessen.</p>

<!--{/div}-->

<!--{div}-->

### Leerspulen

<p><span class="ui">Einstellungen › Lager › Leerspulen</span>: Gewicht der leeren Spule je Hersteller. Bekannt sind z. B. Bambu Lab 237 g, Filament Unger 235 g, Sunlu 221 g. Unbekannt? Wiege einmal eine leere Spule und trag das Gewicht ein, gilt dann für alle Rollen des Herstellers. Abweichende Einzelrollen: Rolle bearbeiten › „Leerspule (g)“.</p>

**Große Rollen (3 kg, 5 kg):** Beim Anlegen das *Rollengewicht* eintragen (z. B. 3000). Für jede Größe gibt es in der Leerspulen-Liste eine eigene Zeile, weil die große Spule viel mehr wiegt (z. B. Polymaker 1 kg: 140 g, 3 kg: 425 g). Große Rollen gehören nicht ins AMS, die App fragt nach und empfiehlt „Externe Spule“ bzw. „Spule am Drucker“.

### Getestete Hersteller

Im Einsatz und geprüft: **Bambu Lab, Sunlu, Filament Unger, Polymaker**, einzeln SainSmart. Bestellmails erkennt die App ohne KI von Bambu Lab, Sunlu, Amazon, Polymaker, Filament Unger, Biqu, HOZO und PayPal-Belegen.

### Bestand übernehmen (Import)

<p><span class="ui">Einstellungen › Datensicherung &amp; Export › Import</span>: oben die Art wählen, Rollen, Kosten / Ausgaben, Drucker oder Drucke (Historie). <b>Vorlage herunterladen</b> gibt eine Beispieldatei mit allen Spalten; ausfüllen und als Excel (.xlsx) oder „CSV UTF-8“ einlesen (Rollen auch direkt aus einem Spoolman-Server). Für Rollen liest die App auch den Export aus Spoolman (CSV oder JSON) und aus Bambuddy (CSV). Die Vorschau zeigt, welche Spalte wohin gehört, dann anlegen. Beim Umstieg erst die Drucker, dann Kosten und Drucke. Sie ordnen sich über den Druckernamen zu. Ein Import lässt sich zurücknehmen, solange mit den Daten nichts passiert ist.</p>

### Rollen ohne Strichcode

Filament-Unger-Rollen haben keinen Karton-Strichcode. Bei der Inventur die **C-Nummer** vom Spulen-Etikett ins Feld „Nummer eintippen“ schreiben (z. B. `C33/023`). Eine neue Nummer mit gleichem Anfang erkennt die App als dieselbe Sorte. Die Nummer lässt sich auch fotografieren: Die Funktion „Nummer vom Etikett lesen“ (Standard an) liest sie per Texterkennung mit **Tesseract** auf dem Server. Das Linux-Skript, Docker und das Add-on bringen Tesseract mit (außer mit `NO_OCR=1`). Unter Windows fehlt es. Ohne Tesseract bleibt das Eintippen.

### Etikettendrucker im Netzwerk <span class="adv">Testphase</span>

Funktion „Etikettendrucker im Netzwerk“ (Standard aus): Papier-Etiketten gehen dann ohne Druckdialog direkt an einen **Brother QL** (z. B. QL-720NW, QL-820NWB, mit DK-Rollen) oder einen Drucker mit **Zebra-Sprache ZPL** (auch TSC, Godex). ⚠ Nicht an echtem Gerät geprüft. In den Einstellungen des Etikettendruckers IP-Adresse und Modell eintragen und ein Testetikett drucken. Andere Drucker (Dymo, Niimbot, USB) gehen über den normalen Druckdialog des Browsers.

### Erste Rollen

Am schnellsten über *Lager › + Ware einbuchen* (mehrere Rollen mit Preis) oder eine Bestellmail. Für Proben gibt es beim Gewicht die Schnellwahl 50 g. Eine Probe kommt ohne Spule. Die App fragt, ob du sie auf eine leere Spule gewickelt hast. Wählst du die Spule aus, zieht die App beim Wiegen deren Gewicht ab. Beim Anlegen einzelner Rollen füllt „Aus Filament-Datenbank übernehmen“ Farbe, Gewicht und Leerspule aus.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e9}-->

## 9. Benachrichtigungen: ntfy, Telegram und E-Mail

<p class="lead"><span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail</span>: <i>Aus</i>, <i>ntfy</i>, <i>Telegram</i> oder, mit der Funktion „E-Mail“, <i>E-Mail</i>. Danach einzeln wählen, welche Meldungen kommen, und eine Ruhezeit festlegen.</p>

<!--{div .cols}-->

<!--{div}-->

### ntfy (ohne Konto)

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. App **ntfy** aufs Handy (Android: Play Store, iPhone: App Store).
1. In Layerholm „Zufällig“ tippen, speichern. Der Themenname ist wie ein Passwort: Wer ihn kennt, liest mit. Deshalb einen zufälligen nehmen.
1. Denselben Namen in der ntfy-App abonnieren.
1. *Testnachricht senden*.

Nutzt du einen eigenen ntfy-Server, trag seine Adresse ohne Benutzer und Passwort ein. Der Server muss direkt antworten, Weiterleitungen folgt die App nicht.

<!--{/div}-->

<!--{div}-->

### Telegram-Bot

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. In Telegram **@BotFather** öffnen, `/newbot`, Namen vergeben.
1. Den **Token** in Layerholm eintragen und speichern.
1. Dem eigenen Bot „Hallo“ schreiben, dann *Chat finden*.
1. *Testnachricht senden*.

Der Bot antwortet nur diesem Chat. Freie Fragen an den Bot brauchen eine KI (Kapitel 15). Namen von Gästen, Kunden oder Leihnehmern nennt er nie.

<!--{/div}-->

<!--{/div}-->

- **Adresse der App:** damit Links in Meldungen funktionieren, die Adresse eintragen, unter der die App erreichbar ist (bei HTTPS die HTTPS-Adresse).
- **Ruhezeit** (z. B. 22–7 Uhr): Nachts kommt nur Dringendes: Druckerfehler, Pausen, Abbrüche, Warnungen beim Druckstart, ein Trockner, der sich nicht abschalten lässt, Notfall-Knopf, Rauchmelder, ein Virenfund, ein geändertes Drucker-Zertifikat, fast voller Speicher, Probleme mit Sicherung oder Belegarchiv, eine geänderte Sicherungsverschlüsselung und Ausfall oder Sicherheit des Gast-Zugangs. Der Rest kommt morgens gesammelt.
- Grenzwerte: Rolle im AMS fast leer (Gramm), „Teil kann runter“ (Betttemperatur, Standard 35 °C).

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-step-notify-way.jpg" alt="Bildschirmfoto (PC): Einstellungen, Weg der Benachrichtigungen" style="max-height:62mm"><figcaption><span class="chip">PC</span>Den Weg wählst du hier</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-step-mail-server.jpg" alt="Bildschirmfoto (PC): Felder für den Mailserver" style="max-height:62mm"><figcaption><span class="chip">PC</span>Die Felder für deinen Mailserver</figcaption></figure>

<!--{/div}-->

### E-Mail (eigener Mailserver)

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Unter <span class="ui">Einstellungen › Funktionen</span> „E-Mail“ einschalten.
1. Unter <span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail</span> die Daten deines Mailanbieters eintragen: Server (SMTP), Port, Verschlüsselung, Benutzer, Passwort und Absender-Adresse. Die Werte nennt dein Anbieter, meist unter „SMTP“ oder „E-Mail-Programm einrichten“.
1. *Test-Mail an mich*.

**Zusätzlich zu ntfy oder Telegram:** Setze das Häkchen *Meldungen zusätzlich per E-Mail*. Jede Meldung geht dann an den gewählten Weg und als Mail an die Adresse unter „Meldungen an“ (leer: Absender-Adresse). Scheitert die Mail, kommt die Meldung auf dem anderen Weg trotzdem an.

### Zertifikat des Mailservers anheften

Ein Mailserver im Heimnetz, etwa auf dem NAS, zeigt oft ein selbst ausgestelltes Standardzertifikat. Dem traut die App zu Recht nicht, und die Test-Mail scheitert. Der Fehler steht dann in einem Kasten unter den Knöpfen, markierbar und mit *Kopieren*, darüber ein Satz, was zu tun ist.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Unter dem Fehler zeigt die App Aussteller, Name, Ablaufdatum und den **Fingerabdruck** des Zertifikats.
1. Öffne am NAS die Zertifikatsverwaltung (Synology: *DSM › Systemsteuerung › Sicherheit › Zertifikat*) und vergleiche den Fingerabdruck (SHA-256) Zeichen für Zeichen.
1. Stimmt er, tippe auf *Diesem Zertifikat vertrauen* und bestätige die Rückfrage. Die App merkt sich genau dieses Zertifikat und testet gleich noch einmal.

Die normale Prüfung kommt weiter zuerst. Nur wenn sie scheitert, gilt die Verbindung, falls der Fingerabdruck genau zum angehefteten passt. Die App prüft das direkt nach dem Aufbau der Verschlüsselung und sendet bei einer Abweichung weder Benutzer noch Passwort. Unter dem Formular steht *Angeheftetes Zertifikat* mit *Vergessen*; tauschst du das Zertifikat am NAS, tippst du darauf und vertraust neu. Ändern sich Mailserver oder Port, fällt es von selbst weg. Besser ist ein gültiges Zertifikat auf dem Mailserver, dann brauchst du das Anheften nicht.

<!--{div .tip .warn tight}-->
**Erprobt:** Versand und Anheften mit dem Mailserver eines Synology-NAS. **Ungeprüft:** andere Mailanbieter.
<!--{/div}-->

Danach kannst du Meldungen per E-Mail statt per ntfy oder Telegram bekommen. Bei „Ich verkaufe“ verschickt die App damit auch Rechnungen, Angebote und Mahnungen an Kunden (Handbuch, Kapitel 16). Beta: Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater. Das Passwort bleibt auf deinem Layerholm-Rechner.

### Telegram-Gruppe (optional)

Mit der Funktion *Telegram-Gruppe* (Standard aus) antwortet der Bot zusätzlich in einer Gruppe, z. B. für Familie oder Werkstatt:

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. In Telegram den Bot in die Gruppe holen (Gruppe › Mitglieder hinzufügen › Bot suchen).
1. In der Gruppe **selbst** (mit dem Telegram-Konto, das auch den Bot-Chat hat) `/gruppe` schreiben, von anderen Mitgliedern nimmt der Bot das nicht an.
1. In Layerholm unter <span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail › Telegram-Gruppe</span> die gemeldete Gruppe übernehmen und auswählen, welche Meldungen auch in die Gruppe gehen (vorausgewählt: Druck fertig, Trocknen fertig, Druckerfehler, Druckwunsch, Monatsbericht).

<!--{.small}-->
In der Gruppe gehen nur /drucker, /bestand, /rolle, /ams, /warteschlange, /knapp und /wuensche (kein Kamerabild, keine Kosten, kein Protokoll, keine KI); Meldungen kommen dort ohne Knöpfe und ohne Fotos. Geslicte Druckdateien (bis 20 MB) nimmt der Bot nur im eigenen Chat an und legt sie in die Warteschlange.

<!--{/section}-->

<!--{section .kap #e3b}-->

## 10. Drucken für Freunde einrichten

<!--{.lead}-->
Bei „Für Freunde und Bekannte“ und „Ich verkaufe“: Freunde schicken Druckwünsche über den Gast-Zugang. Er ist ein kleines zweites Programm neben der App. Du kannst den Gast-Zugang auch nur intern betreiben. Unter Docker und im Home-Assistant-Add-on geht das nicht. Einmal einrichten, dann läuft es über Einladungen.

<!--{div .pair .short style="--qh:80mm"}-->

<figure class="desk"><img src="../booklets/images/desk-set-other.jpg" alt="Bildschirmfoto (PC): Einstellungen › Drucken für andere"><figcaption><span class="chip">PC</span>Einstellungen › Drucken für andere</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-guest.jpg" alt="Bildschirmfoto (Handy): So sieht es der Gast"><figcaption><span class="chip m">Handy</span>So sieht es der Gast</figcaption></figure>

<!--{/div}-->

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. <span class="ui">Einstellungen › Drucken für andere › Texte für Gäste</span>: den **Namen deiner Werkstatt** eintragen, so erscheinst du bei deinen Gästen und im Nachrichtenverlauf (ohne Angabe: „Werkstatt“). Dazu freiwillig einen **Kontakt für Datenschutzfragen** (z. B. eine E-Mail-Adresse); er steht im Datenschutzhinweis, den Gäste bei der Einladung und später unter *Mein Konto* sehen.
1. Optional: Die Funktion *Mehrere Farben je Wunsch* (unter <span class="ui">Einstellungen › Funktionen</span>) erlaubt Gästen bis zu vier Farben je Wunsch; aus, nimmt die App nur eine Farbe an.
1. Am selben Ort: die **Material-Hilfe für Wünsche** anpassen (eine Zeile je Material). Die Kontodauer der Gäste legst du beim Einladen fest. Der Gast-Zugang löscht abgelaufene Konten nach 30 Tagen.
1. Den **Gast-Zugang** einschalten (Funktion *Gast-Zugang* unter <span class="ui">Einstellungen › Funktionen</span>; Windows: Setup-Aufgabe *Gast-Zugang einrichten*, Docker: `GATEWAY_ENABLED=1` und in der `docker-compose.yml` die Zeile mit `3100:3100` freischalten, Home Assistant: Add-on-Option `guest_gateway` (vorher `gast_pforte`) und unter *Netzwerk* den Port 3100 eintragen). **Linux und Proxmox** brauchen drei Schritte, als root: Erstens ändere in `/var/lib/layerholm-gateway/gateway.env` die Zeile `GATEWAY_ENABLED=0` in `GATEWAY_ENABLED=1`. Zweitens starte `systemctl enable --now layerholm-gateway`. Drittens schalte in der Oberfläche die Funktion ein (Knopf auf der Seite *Gäste*). Bei der Erstinstallation erledigt `WITH_GATEWAY=1 bash layerholm/install.sh` die ersten beiden Schritte. Danach verbindet sich die App innerhalb weniger Sekunden mit dem Gast-Zugang; die Seite *Gäste* zeigt „Gast-Zugang verbunden“ von selbst. Ohne verbundenen Gast-Zugang steht nirgends „Gast einladen“, die Seite <span class="ui">Mehr › Gäste</span> erklärt es dann. Der Einrichtungs-Assistent fragt dazu: nur im Heimnetz oder auch von außen (dann mit HTTPS-Proxy).
1. Unter <span class="ui">Mehr › Gäste</span> trägst du beim ersten Mal die **Adresse des Gast-Zugangs für Gäste** ein (nur Protokoll und Rechner, z. B. `https://gast.example.de` oder im Heimnetz `http://layerholm.local:3100`) und legst dann eine Einladung an. Der Link gilt einmal und 7 Tage (1–30 wählbar) und wird nur direkt nach dem Anlegen angezeigt, gleich kopieren und schicken. Damit legt der Freund sein Konto im Gast-Zugang an.
1. Der Einladungstext enthält die feste **Anmeldeadresse** (deine Adresse plus `/guest`, bei einem älteren Gast-Zugang `/gast`): „Später meldest du dich hier an.“ Der Gast setzt dafür ein Lesezeichen. Die Adresse steht auch auf der Seite Gäste unter *Anmeldeseite für Gäste*, mit *Kopieren* und *Ändern*.

### Gäste von unterwegs

Im Heimnetz erreichen Gäste den Gast-Zugang direkt. **Unter Docker und im Home-Assistant-Add-on** zählt ab Werk jeder Gast als „von außen“: Bei *Zugang von außen: Aus* kommt niemand hinein. Dort brauchst du auch zu Hause HTTPS und den eingeschalteten Zugang von außen. Von unterwegs kommen Gäste nur über **HTTPS**: ein Proxy vor dem Gast-Zugang, am Router nur Port 443, nie 3100 oder 3101. Der Gast-Zugang lehnt Anfragen von außen ohne HTTPS selbst ab. Die App selbst brauchst du dafür nicht freizugeben. Die Schritte stehen in Kapitel 12, Abschnitt „Gast-Zugang von außen erreichbar machen“.

Zusätzlich wählst du in der App unter <span class="ui">Mehr › Gäste › Zugang von außen</span>, wer von außen hinein darf. Die Wahl gilt erst nach <span class="ui">Speichern</span>:

<table class="t">
    <tr><th style="width:62mm">Wahl</th><th>Bedeutung</th></tr>
    <tr><td><b>Aus (nur Heimnetz)</b></td><td>Vorgabe. Gäste von außen bekommen beim Anmelden „nur Heimnetz“. Unter Docker und im Add-on kommt so kein Gast herein.</td></tr>
    <tr><td><b>An, mit Zwei-Faktor</b> (empfohlen)</td><td>Passwort und 6-stelliger Code aus einer Authenticator-App.</td></tr>
    <tr><td><b>An, mit sicherem Passwort</b></td><td>Langes Passwort, kein Code. Weniger sicher.</td></tr>
  </table>

<!--{.small}-->
Lockern (von „Aus“ auf „An“, von Zwei-Faktor auf sicheres Passwort) fragt vorher nach, verschärfen nicht. Bestehende Installationen behalten ihre Einstellung, bis du hier etwas wählst. Die App schickt die Wahl nach jeder Änderung und nach jedem Neuaufbau an den Gast-Zugang.

<!--{div .tip .warn tight}-->
**Sicherheit:** Gäste erreichen nur den Gast-Zugang. Lager, Drucker, Kamera, Einstellungen und Sicherungen der App bleiben für sie unerreichbar; hochgeladene Dateien prüft der Gast-Zugang, und die App prüft sie nach dem Abholen noch einmal. Lässt du Gäste von außen zu, öffnest du trotzdem eine Tür ins Netz. Schalte das nur ein, wenn du es brauchst.
<!--{/div}-->

<!--{div .tip tight}-->
**Datenschutz:** Mit Gästen speicherst du Namen, Nachrichten, Fotos und Dateien anderer Menschen. Benachrichtigungen zu Wünschen nennen keine Namen und Inhalte. Beim Löschen eines Gasts verschwinden seine Wünsche, auch angenommene, mit Fotos und Dateien.

Gäste können ihr Konto auch selbst löschen (mit ihrem Passwort); eine Löschliste hält gelöschte Gäste auch nach dem Zurückspielen einer älteren Sicherung gelöscht. Nach mehreren falschen Passwörtern sperrt der Gast-Zugang die Adresse für eine Weile.

Der Gast-Zugang speichert die volle Internetadresse eines Gasts höchstens 7 Tage; das Protokoll der App kürzt Adressen und bleibt bis zu 90 Tage; Sicherungen bleiben bis zum Ende ihrer Aufbewahrung.

Der Datenschutzhinweis der App ist eine Vorlage für den privaten Rahmen. Verkaufst du oder hast du viele fremde Gäste, prüfe (oder lass prüfen), ob er ausreicht. Welche Pflichten im Einzelfall gelten, kann die App nicht beurteilen, keine Rechtsberatung.
<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e4}-->

## 11. Zugriff: Handy, Adresse, unterwegs, HTTPS

<!--{div .cols}-->

<!--{div}-->

### Als App aufs Handy

Adresse im Browser öffnen › *Zum Startbildschirm hinzufügen* (Android: Menü ⋮, iPhone: Teilen-Symbol). Danach startet Layerholm wie eine App.

<!--{.small}-->
Am bequemsten: Der Einrichtungs-Assistent zeigt beim ersten Start einen **QR-Code**. Scanne ihn mit der Handy-Kamera.

### Die Adresse

- `http://layerholm.local:3000`, den Namen richtet die Installation ein (Container/Pi heißt `layerholm`). Geht auf Handy, Windows und Mac ohne Einstellung am Router.
- `http://192.168.1.50:3000` geht immer (die IP-Adresse des Rechners).
- `http://layerholm.fritz.box:3000`, wenn das Gerät in der FRITZ!Box `layerholm` heißt.
- **Ohne `:3000`** geht es nur mit einem Webserver davor: Caddy auf demselben Rechner (`WITH_PROXY=1`, Kapitel 4) oder ein vorhandener Reverse-Proxy (Abschnitt „Reverse-Proxy auf einem anderen Gerät“).
- Eigene Namen wie `layerholm.home` brauchen einen lokalen DNS (z. B. Pi-hole oder AdGuard Home: DNS-Umschreibung auf die IP des Containers), und für die Adresse ohne Portnummer ebenfalls einen Webserver davor.

<!--{/div}-->

<!--{div}-->

### Von unterwegs

**Empfohlen: VPN** ins Heimnetz, z. B. WireGuard an der FRITZ!Box (*Internet › Freigaben › VPN (WireGuard)*, Handy per QR-Code verbinden) oder Tailscale. Bei DS-Lite-Anschlüssen ist Tailscale meist einfacher. Über VPN gilt das Handy als „zu Hause“, nichts ist offen im Internet.

<div class="tip warn"><b>Docker, NAS und Home-Assistant-Add-on: nur per VPN.</b> Dort erkennt die App nicht sicher, ob jemand von außen kommt. Gib am Router keinen Port auf die App frei, auch nicht über einen Reverse-Proxy. Gäste kommen über den Gast-Zugang (Kapitel 10).</div>

<div class="tip warn"><b>Ohne VPN, also offen im Internet</b> (nur Proxmox, Raspberry Pi, Linux und Windows), nur mit diesen Schritten:
        <ol style="padding-left:5mm;margin:4px 0 0">
          <li>HTTPS mit echtem Zertifikat einrichten (Kapitel 12).</li>
          <li>Für jedes Konto, das von außen darf, die <b>Zwei-Faktor-Anmeldung</b> einrichten (Kapitel 6), ohne sie kommt niemand von außen hinein; eine Anmeldung aus dem Heimnetz gilt draußen erst nach Code. Gäste laufen über den Gast-Zugang und brauchen das nicht (Kapitel 10). Von außen zählt die App Anmeldeversuche je Adresse und je Konto. Auch ein richtiges Passwort ohne Zwei-Faktor zählt als Fehlversuch und steht im Protokoll.</li>
          <li><span class="ui">Einstellungen › Konto &amp; Benutzer › Zugriff von außen</span> einschalten (geht nur aus dem Heimnetz).</li>
          <li><b>Gib am Router nur Port 443 frei</b> (FRITZ!Box: <i>Internet › Freigaben › Portfreigaben</i>), nie 80 oder 3000. Unverschlüsselte Anfragen lehnt Layerholm von außen ab. Wohin 443 zeigt, hängt von deiner Installation ab:
            <table class="t" style="margin-top:2mm">
              <thead><tr><th style="width:42mm">Installation</th><th>443 weiterleiten auf</th></tr></thead>
              <tr><td>Caddy im Container (<code>WITH_PROXY=1</code>)</td><td>den Container bzw. den Pi</td></tr>
              <tr><td>Reverse-Proxy auf anderem Gerät</td><td>dieses Gerät, und seine Adresse in Layerholm eintragen (Abschnitt unten)</td></tr>
              <tr><td>Windows</td><td>Layerholms eigenes HTTPS auf einem freien Port, z. B. 8443 (Seite „HTTPS“ im Setup oder <code>start-windows.cmd</code>), oder das Gerät mit dem Reverse-Proxy</td></tr>
            </table></li>
          <li>Gäste von außen zusätzlich erlauben: <span class="ui">Mehr › Gäste › Zugang von außen</span>, dann <span class="ui">Speichern</span> (Kapitel 10 und 12). Sonst kommen nur die übrigen Konten herein.</li>
        </ol>Ausgeschaltet (Standard) lehnt Layerholm jede Anfrage aus dem Internet ab.</div>

### Reverse-Proxy auf einem anderen Gerät

Steht der Webserver davor nicht auf demselben Rechner, z. B. **Nginx Proxy Manager**, **Traefik** oder der Reverse-Proxy des **NAS**, auch im Docker-Netz, sieht Layerholm jede Anfrage nur von dessen Adresse. Ohne den Eintrag kommst du zu Hause wie gewohnt hinein, von unterwegs weist die App dich ab und nennt dir den Grund.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Layerholm **über den Proxy** aufrufen und <span class="ui">Einstellungen › Konto &amp; Benutzer › Zugriff von außen</span> öffnen. Die Seite zeigt, von welcher Adresse sie gerade aufgerufen wurde.
1. Diese Adresse ins Feld **„Reverse-Proxy auf einem anderen Gerät (IP-Adressen)“** eintragen und speichern.

<!--{.small}-->
Nur IP-Adressen aus dem Heimnetz, höchstens 10; ändern geht nur aus dem Heimnetz. Ein Proxy auf demselben Rechner (z. B. Caddy mit `WITH_PROXY=1`) gilt immer und muss nicht eingetragen werden. Der Proxy muss die Adresse des Aufrufers im Feld `X-Forwarded-For` mitschicken, das machen die genannten von selbst.

### HTTPS mit echtem Zertifikat

Nötig für NFC direkt in der App, für **Offline lesen** (Funktion „Offline lesen und vormerken“, Standard aus: zuletzt gesehene Seiten bleiben auf dem Gerät, über `http://` mit IP-Adresse geht das nicht) und eine App-Installation ohne Warnung. Mit eigener Domain oder einem kostenlosen DynDNS-Namen und einem Skript, Schritt für Schritt in Kapitel 12.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e4b}-->

## 12. HTTPS Schritt für Schritt <span class="adv">für Fortgeschrittene</span>

<!--{.lead}-->
Ohne HTTPS läuft Layerholm genauso, nur NFC direkt in der App, Offline lesen, die App-Installation ohne Warnung und der Zugriff von außen brauchen es. Ein echtes Zertifikat gibt es nur für einen Namen im Internet: eine eigene Domain oder einen DynDNS-Namen. Das Skript `https-setup.sh` holt es bei Let's Encrypt, trägt es in Caddy ein und kümmert sich um die Erneuerung. Am Router wird dafür **nichts freigegeben**.

<!--{div .tip tight}-->
**Freiwilliger Helfer, setzt Caddy voraus:** `https-setup.sh` braucht den Webserver Caddy auf demselben Rechner. Fehlt er, zuerst `WITH_PROXY=1 bash layerholm/install.sh` ausführen (Kapitel 4). Hast du schon einen eigenen Reverse-Proxy mit Zertifikat (Nginx Proxy Manager, Traefik, NAS), brauchst du das Skript nicht. Dann nur dessen Adresse eintragen (Kapitel 11).
<!--{/div}-->

<!--{div .tip tight}-->
**So hängt es zusammen:** Let's Encrypt prüft, dass dir der Name gehört, indem das Skript über die Schnittstelle deines Anbieters kurz einen Texteintrag (TXT) anlegt. Deshalb braucht es einmal einen Zugangsschlüssel des Anbieters. Er bleibt nur auf deinem Layerholm-Rechner. Danach muss der Name **zu Hause** auf Layerholm zeigen.
<!--{/div}-->

### Was am Handy ohne HTTPS fehlt

Anmelden geht über http. Die Anmeldeseite zeigt dir einen Hinweis, wenn du ohne HTTPS verbunden bist und nicht auf dem Rechner selbst arbeitest. Der Browser bindet einige Funktionen an HTTPS: Layerholm als eigene App auf dem Startbildschirm, „Offline lesen und vormerken“ (nur das Lesen), NFC lesen und schreiben in der App, das Kamera-Livebild und teils die Zwischenablage. Chrome und Safari nennen die Seite „nicht sicher“ und bieten manchmal keinen Passwort-Speicher an. Das QR-Foto über die Kamera-App und alles andere läuft weiter. Von außerhalb deines Heimnetzes lässt Layerholm dich ohne HTTPS nicht herein. Bei Docker und auf dem NAS brauchst du dafür einen Reverse-Proxy mit Zertifikat (Kapitel 11), das Skript `https-setup.sh` läuft dort nicht.

### Welcher Anbieter?

<table class="t split">
    <tr><th style="width:44mm">Du hast …</th><th style="width:52mm">Im Skript</th><th>Das brauchst du vom Anbieter</th></tr>
    <tr><td>noch nichts</td><td>DuckDNS, deSEC oder ddnss</td><td>Kostenlos anmelden, Namen anlegen (z. B. <code>meinname.duckdns.org</code> oder <code>meinname.dedyn.io</code>), Token kopieren. Bei ddnss beim Host <i>Wildcard</i> und <i>TXT</i> einschalten, dann den Update-Key.</td></tr>
    <tr><td>einen <b>DynDNS-Namen</b></td><td>ddnss, DuckDNS, deSEC, dynv6, Dynu</td><td>Token bzw. Update-Key aus dem Kundenbereich (Dynu: Client-ID und Secret unter <i>API Credentials</i>).</td></tr>
    <tr><td>eine <b>eigene Domain</b></td><td>Cloudflare, IONOS, Hetzner, INWX, netcup, all-inkl, Porkbun</td><td>Einen API-Zugang mit dem Recht, DNS-Einträge zu ändern. Die Frage im Skript sagt, welcher Wert gemeint ist (z. B. Cloudflare: API-Token und Zone-ID; IONOS: Präfix und Secret aus dem Entwickler-Bereich).</td></tr>
    <tr><td>einen anderen Anbieter mit API</td><td>„Anderer Anbieter“</td><td>acme.sh kennt über 150 Anbieter. In der Liste <code>github.com/acmesh-official/acme.sh/wiki/dnsapi</code> den Namen (z. B. <code>dns_gandi_livedns</code>) und die Variablen nachsehen und im Skript als <code>NAME=WERT</code> eingeben.</td></tr>
    <tr><td>einen Anbieter <b>ohne API</b> (z. B. Strato, No-IP, MyFRITZ)</td><td>„Eigene Zertifikat-Dateien“</td><td>Zertifikat und Schlüssel als PEM-Datei, z. B. vom Hoster gekauft oder von einem anderen Gerät. Erneuert sich nicht selbst. Hast du dort eine eigene Domain, wähle „Eigene Domain OHNE DNS-Schnittstelle“, kostenlos über DuckDNS, dynv6 oder deSEC. Sonst nimm einen kostenlosen deSEC- oder DuckDNS-Namen nur für Layerholm.</td></tr>
    <tr><td>Layerholm soll sowieso <b>von außen</b> erreichbar sein (nur Proxmox, Raspberry Pi, Linux)</td><td>„Caddy holt das Zertifikat selbst“</td><td>Der Name zeigt im Internet auf deinen Anschluss, am Router ist Port 443 auf Layerholm weitergeleitet (Kapitel 11: vorher Zwei-Faktor und „Zugriff von außen“). Kein Zugangsschlüssel nötig.</td></tr>
  </table>

### Proxmox-Container, Raspberry Pi, Debian/Ubuntu

1. **Skript starten.** Öffne das Terminal in dem Ordner, in dem du das Paket entpackt hast (Proxmox: Container › *Konsole*, dann `cd /root`; Raspberry Pi: per SSH anmelden) und gib ein (auf dem Raspberry Pi mit `sudo` davor): <pre>bash layerholm/https-setup.sh</pre> Anbieter aus der Liste wählen. Bei DynDNS-Namen fragt das Skript den Namen (`meinname.ddnss.de`) und einen Vornamen für die App (Enter = `layerholm`), bei eigener Domain die volle Adresse (`layerholm.meine-domain.de`). Dann die Zugangsdaten, Geheimes wird beim Tippen nicht angezeigt. Nach **1–3 Minuten** meldet das Skript „Fertig: https://…“ und nennt den A-Eintrag, den der Name braucht, z. B. `layerholm.meinname.ddnss.de → 192.168.1.50`.
1. **Den Namen zu Hause auf Layerholm zeigen lassen.** Ohne diesen Schritt findet der Browser die App unter dem neuen Namen nicht. Eine Möglichkeit reicht: <table class="t"> <tr><th style="width:44mm">Du hast …</th><th>So geht’s</th></tr> <tr><td><b>Empfohlen:</b> für alle</td><td>Beim Anbieter für den Namen der App einen <b>A-Eintrag</b> mit der Container-IP anlegen (eigene Domain: im DNS-Bereich; DynDNS: einen eigenen Host nur für Layerholm, der nicht vom Router aktualisiert wird).<br><br>In der FRITZ!Box unter <i>Heimnetz › Netzwerk › Netzwerkeinstellungen › DNS-Rebind-Schutz</i> den Namen als Ausnahme eintragen. Sonst blockt die Box die Antwort.<br><br><b>Am zuverlässigsten:</b> Jeder DNS-Server der Welt liefert dieselbe, richtige Antwort.</td></tr> <tr><td><b>AdGuard Home</b> oder <b>Pi-hole</b></td><td>AdGuard: <i>Filter › DNS-Umschreibungen › hinzufügen</i>; Pi-hole: <i>Local DNS › DNS Records</i>. Domain <code>layerholm.meinname.ddnss.de</code>, Antwort die IP des Containers (z. B. <code>192.168.1.50</code>). <b>Achtung:</b> Das klappt nur zuverlässig, wenn alle Geräte <i>ausschließlich</i> AdGuard/Pi-hole fragen. Steht im Router (z. B. FRITZ!Box › <i>Internet › Zugangsdaten › DNS-Server</i>) daneben ein zweiter DNS-Server, kommt mal die Antwort aus dem Internet, und dann ist die Seite zu Hause zeitweise „nicht erreichbar“. Nimm im Zweifel diesen Weg.</td></tr> <tr><td>nur <b>einen PC</b></td><td>Als Administrator in <code>C:\Windows\System32\drivers\etc\hosts</code> eine Zeile <code>192.168.1.50 layerholm.meinname.ddnss.de</code> ergänzen.</td></tr> </table>
1. **Ausprobieren.** Im Heimnetz `https://layerholm.meinname.ddnss.de` öffnen, das Schloss in der Adresszeile muss ohne Warnung erscheinen. Auf dem Handy die alte App vom Startbildschirm löschen und unter der neuen Adresse neu hinzufügen.
1. **In der App eintragen.** <span class="ui">Einstellungen › Benachrichtigungen &amp; E-Mail</span> › „Adresse der App“ auf die neue Adresse setzen (für Links in Meldungen) und unter <span class="ui">Einstellungen › Lager › QR-Codes und NFC</span> die Adresse für neue Deckel und Schilder. Schon gedruckte Deckel und Schilder mit der alten Adresse gehen weiter.

Zertifikate von Let's Encrypt gelten 90 Tage und **erneuern sich alle 60 Tage selbst**. Nachsehen: `/root/.acme.sh/acme.sh --list`. Anbieter oder Namen wechseln: das Skript noch einmal starten, das alte Zertifikat wird dann nicht mehr erneuert.

### Home Assistant, Windows, Docker, oder Linux ohne Caddy

Hier gibt es keinen Caddy (unter Linux ohne `WITH_PROXY=1` auch nicht); Layerholm spricht HTTPS selbst und braucht zwei Dateien im PEM-Format: Zertifikat (`fullchain.pem`) und Schlüssel (`privkey.pem`).

- **Home Assistant:** Zertifikat mit dem Add-on *Let's Encrypt* (kann viele DNS-Anbieter) oder *Duck DNS* holen, beide legen die Dateien im Ordner `ssl` ab. Dann im Layerholm-Add-on unter *Konfiguration* „https“ einschalten, die beiden Dateinamen eintragen und unter *Netzwerk* beim Port 8443 eine Nummer vergeben (Kapitel 5).
- **Windows mit dem Setup:** Auf der Seite „HTTPS“ wählst du Zertifikat und Schlüssel als PEM-Dateien, der Schlüssel ohne Passwort. Das Setup erzeugt kein Zertifikat. Hattest du HTTPS mit `start-windows` eingerichtet, trägst du die Angaben dort neu ein. Ein Reverse-Proxy auf einem anderen Gerät geht auch (Kapitel 11).
- **Windows mit `start-windows.cmd`:** Hol die beiden Dateien von einem anderen Gerät oder mit einem ACME-Programm für Windows. Gib sie im Fenster „Layerholm einrichten“ bei *HTTPS* mit Port (z. B. 8443) an. Läuft das Zertifikat ab, spielst du neue Dateien ein. Für Dauerbetrieb ist ein Container besser.
- **Docker:** Umgebungsvariablen `HTTPS_PORT`, `TLS_CERT` und `TLS_KEY` (Pfade im Container) setzen und den Port im Heimnetz öffnen (in `docker-compose.yml`, nie am Router), oder einen vorhandenen Reverse-Proxy (Reverse-Proxy des NAS, Caddy, Traefik, Nginx Proxy Manager) davorsetzen und seine Adresse unter <span class="ui">Zugriff von außen</span> eintragen (Kapitel 11). Ein fertiges Beispiel mit Caddy liefert das Paket mit (`docker-compose.https.yml` und `Caddyfile.example`, Kapitel 5, Docker).

Die Adresse lautet dann z. B. `https://layerholm.meinname.ddnss.de:8443`; der Name muss wie in Schritt 2 zu Hause auf den Rechner zeigen.

### Gast-Zugang von außen erreichbar machen

Der Gast-Zugang hat einen eigenen Weg ins Internet, getrennt von der App. Er läuft auf Port 3100 und braucht einen Reverse-Proxy mit HTTPS davor. Die vollständige Anleitung mit allen Varianten liegt im Paket: `gateway/HTTPS-GUIDE.md`.

<!--{div .tip .warn tight}-->
**Teilweise erprobt:** Beim Autor lief dieser Weg mit FRITZ!Box-Freigabe, Caddy und HTTPS mit echten Gästen. Fotos und Dateien haben echte Gäste noch nicht angehängt. Andere Proxys sind ungeprüft. Die Beispiele folgen der Dokumentation der Programme. Probiere sie mit einem Testgast, bevor du Freunde einlädst. Wer den Gast-Zugang öffnet, betreibt ihn selbst und trägt die Verantwortung für die Daten der Gäste, nicht der Autor.
<!--{/div}-->

<ol>
    <li><b>Namen besorgen.</b> Eine eigene Domain oder ein DynDNS-Name (z. B. <code>gaeste.meine-domain.de</code>), der auf deinen Router zeigt. Wähle keinen Klarnamen: Zertifikate stehen in öffentlichen Protokollen.</li>
    <li><b>Port 443 weiterleiten.</b> Am Router (FRITZ!Box: <i>Internet › Freigaben › Portfreigaben</i>) Port 443 auf den Rechner mit dem Proxy leiten. Nur 443, nie 3100 oder 3101.</li>
    <li><b>Proxy einrichten.</b> Am einfachsten ist Caddy; er holt und erneuert das Zertifikat selbst. In <code>/etc/caddy/Caddyfile</code>:
<pre>gaeste.meine-domain.de {
    reverse_proxy 127.0.0.1:3100 {
        header_up X-Forwarded-For {remote_host}
    }
}</pre>
      Schreibe keine <code>log</code>-Zeile dazu, dann führt Caddy kein Zugriffsprotokoll. Auf Linux erledigt <code>sudo bash /opt/layerholm/gateway/gateway-https.sh gaeste.meine-domain.de</code> diesen Schritt und Schritt 4 (<code>--dry-run</code> zeigt vorher, was passiert). Hast du Nginx Proxy Manager oder den Proxy deines NAS, legst du dort einen Host mit demselben Ziel an.</li>
    <li><b>Gast-Zugang auf den Proxy einstellen.</b> In <code>gateway.env</code> im Datenordner des Gast-Zugangs (<code>/var/lib/layerholm-gateway/</code>): <code>GATEWAY_PROXY=1</code> und <code>GATEWAY_COOKIE_SECURE=1</code>. Läuft der Proxy auf einem anderen Gerät als der Gast-Zugang (NAS, Docker-Netz), trägst du seine Adresse in <code>GATEWAY_PROXY_ADDRESSES</code> ein, z. B. <code>192.168.1.5</code>. Im Home-Assistant-Add-on trägst du die Adresse stattdessen bei der Option <code>guest_proxy</code> ein. Ohne den Eintrag bekommen alle Gäste von außen „403“. Gast-Zugang und Proxy neu starten.</li>
    <li><b>Zugang in der App freigeben.</b> <span class="ui">Mehr › Gäste › Zugang von außen</span>: <i>An, mit Zwei-Faktor</i> wählen. Danach auf <span class="ui">Speichern</span> tippen, sonst bleibt die alte Wahl. Die Adresse des Gast-Zugangs für Gäste (<code>https://gaeste.meine-domain.de</code>) trägst du beim ersten Einladen ein, später änderst du sie unter <i>Anmeldeseite für Gäste</i>.</li>
    <li><b>Mit Mobilfunk testen.</b> Auf dem Handy ohne WLAN <code>https://gaeste.meine-domain.de/guest</code> öffnen.</li>
  </ol>

**App und Gast-Zugang.** Die App spricht mit dem Gast-Zugang immer über HTTPS. Nur auf demselben Gerät ist `http://127.0.0.1:3101` erlaubt, dann entfällt dieser Schritt. Auf getrennten Geräten braucht der Gast-Zugang (oder ein Proxy davor) ein Zertifikat, dem die App vertraut: Caddy mit `tls internal` auf Port 3443 erzeugt eines, das Stammzertifikat kopierst du auf den Rechner der App und gibst es ihr mit `NODE_EXTRA_CA_CERTS` bekannt, dazu `GATEWAY_URL` und `GATEWAY_KEY_FILE` in der App-Umgebung. Port 3101 bleibt ein interner Port und kommt nie in den Router. Die einzelnen Zeilen stehen in `gateway/HTTPS-GUIDE.md`, Schritt 2.

### Protokolle begrenzen: höchstens 7 Tage

Der Gast-Zugang löscht die volle Internetadresse eines Gasts nach 7 Tagen. Damit anderswo keine Adresse länger liegt, begrenzt du die Protokolle der Dienste dazwischen:

<ul>
    <li><b>Proxy:</b> Caddy ohne <code>log</code>-Zeile schreibt kein Zugriffsprotokoll. Willst du eines, gib ihm höchstens 7 Tage (<code>roll_keep_for 168h</code>). Nginx und Nginx Proxy Manager stellst du dort ein.</li>
    <li><b>Journal des Rechners (systemd):</b> Lege <code>/etc/systemd/journald.conf.d/layerholm.conf</code> an mit
<pre>[Journal]
MaxRetentionSec=7d</pre>
      und starte den Dienst neu: <code>systemctl restart systemd-journald</code>. Das Journal behält dann höchstens 7 Tage.</li>
    <li><b>Router und DynDNS-Anbieter:</b> Der Anbieter sieht die Adresse deines Anschlusses, ein Router mit Protokoll kann Verbindungen zu Port 443 aufzeichnen. Das stellst du dort ein. Nimm keinen Cloud-Proxy und keinen Tunnel (Cloudflare Proxy u. a.): Sie sehen den ganzen Verkehr samt Passwörtern.</li>
  </ul>

### Wenn es hakt

<table class="t">
    <tr><th style="width:62mm">Meldung / Verhalten</th><th>Lösung</th></tr>
    <tr><td>„Zertifikat konnte nicht geholt werden“</td><td>Zugangsdaten vertippt, API beim Anbieter nicht freigeschaltet (z. B. Porkbun: API je Domain einschalten) oder bei ddnss <i>Wildcard</i>/<i>TXT</i> aus. Genaues steht in <code>/root/.acme.sh/acme.sh.log</code>. Korrigieren und das Skript neu starten.</td></tr>
    <tr><td>„Das ist kein gültiger Name“ / „Das sieht nicht nach … aus“</td><td>Nur den Namen eingeben, ohne <code>https://</code>. Bei DynDNS den Namen beim Anbieter (<code>meinname.ddnss.de</code>), nicht mit <code>layerholm.</code> davor.</td></tr>
    <tr><td>Seite <b>manchmal</b> nicht erreichbar, dann wieder doch</td><td>Fast immer DNS: Der Name zeigt mal auf den Container, mal auf die Internet-Adresse des Anschlusses (die zu Hause nicht durchkommt). Typisch bei AdGuard/Pi-hole mit einem zweiten DNS-Server im Router. Lösung: A-Eintrag beim Anbieter (Schritt 2, erste Zeile). Prüfen am PC: <code>nslookup layerholm.meinname.ddnss.de</code> mehrmals. Es muss immer die Container-IP kommen.</td></tr>
    <tr><td>Seite nicht erreichbar unter dem neuen Namen</td><td>Schritt 2 fehlt oder greift nicht. Am Handy: <i>Privates DNS</i> (Android) bzw. <i>iCloud Privat-Relay</i> (iPhone) ausschalten, die fragen an AdGuard und FRITZ!Box vorbei. WLAN kurz aus und ein.</td></tr>
    <tr><td>Zertifikatswarnung im Browser</td><td>Die App wurde über die IP oder <code>layerholm.home</code> aufgerufen. Das Zertifikat gilt nur für den Namen aus dem Skript.</td></tr>
    <tr><td>Gäste sehen „Von außen geht die Anmeldung nur über eine verschlüsselte Verbindung“ oder „403“</td><td>Proxy nicht eingetragen (<code>GATEWAY_PROXY=1</code>, bei einem Proxy auf anderem Gerät <code>GATEWAY_PROXY_ADDRESSES</code>), oder die Adresse beginnt mit <code>http://</code>. Der Gast-Zugang erkennt einen Proxy nur an dieser Adresse.</td></tr>
    <tr><td>In der App steht „Gast-Zugang nicht erreichbar“ mit „fetch failed“</td><td>Die App vertraut dem Zertifikat des Gast-Zugangs nicht (<code>NODE_EXTRA_CA_CERTS</code>), der Name passt nicht zum Zertifikat, oder der Proxy läuft nicht.</td></tr>
    <tr><td>Unterwegs geht es nicht</td><td>Richtig so: Der Name zeigt nur zu Hause auf Layerholm. Von unterwegs per VPN (Kapitel 11). Dann geht derselbe Name auch dort.</td></tr>
  </table>

<!--{/section}-->

<!--{section .kap #e7}-->

## 13. Filamentprofile aus dem Slicer einspielen <span class="adv">für Fortgeschrittene</span>

<!--{.lead}-->
Pflegst du im Slicer eigene Filamentprofile, kannst du sie einspielen, aus Bambu Studio, OrcaSlicer, PrusaSlicer, SuperSlicer oder Cura. Die App zeigt dann Temperaturen, Flussrate und Preis im Steckbrief und listet auf, was gegenüber einem Vergleichsprofil geändert ist.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Exportieren: Bambu Studio / OrcaSlicer *Datei › Exportieren › Preset-Paket exportieren* (eigene **Filament**-Profile anhaken); PrusaSlicer / SuperSlicer *Datei › Export › Config-Bundle exportieren* (eine Datei mit allen Profilen) oder die .ini aus dem Benutzerordner; Cura *Einstellungen › Materialien › Exportieren* (.xml.fdm_material).
1. In der App: <span class="ui">Einstellungen › Lager › Filamentprofile aus dem Slicer</span> › Datei hochladen. Welcher Slicer, erkennt die App am Inhalt.
1. Im **Steckbrief** einer Sorte (Lager › Sorte aufklappen › Steckbrief &amp; Mindestbestand) das passende Profil wählen. Bei neuen Rollen erscheinen eigene Profile in der Filament-Suche ganz oben („Eigenes Profil“).

**Eigene Druckwerte:** Findest du beim Kalibrieren K-Wert, Flow-Ratio, Temperaturen oder Tempo heraus, speicherst du sie je Sorte oder Rolle und je Düse. Den Knopf *Kalibrierung* findest du in der Rollenkarte und im Steckbrief der Sorte. In der AMS-Ansicht steht der K-Wert unter jeder Rolle.

<figure class="desk"><img src="../booklets/images/desk-step-calibration.jpg" alt="Bildschirmfoto (PC): Gespeicherte Druckwerte eines Filaments für zwei Düsen" style="max-height:67mm"><figcaption><span class="chip">PC</span>Druckwerte eines Filaments für zwei Düsen</figcaption></figure>

<p><span class="ui">Mehr › Sorten &amp; Farben › Filamentprofile</span> zeigt je Profil nur, was gegenüber dem <b>Vergleichsprofil</b> geändert ist, gegliedert wie in Bambu Studio. Womit verglichen wird, wählst du oben im Profil unter <b>Vergleichen mit</b>:</p>

- **Generic-Profil (Bambu Studio):** die Vorgabe: „Generic PLA/PETG/… @BBL“ derselben Düse. Der Dialog nennt es genau, z. B. „Verglichen mit Generic PLA @BBL H2C 0.4 nozzle aus Bambu Studio“.
- **Ein eigenes Profil:** jedes eingespielte Profil, gleiches Material zuerst. Für Profile aus OrcaSlicer, PrusaSlicer oder Cura ist das der bessere Weg: Deren Generic-Werte hat die App nicht, ein Hinweis sagt das.

Die Wahl merkt sich das Gerät je Sorte, auch für die anderen Düsen der Sorte. Werte, die es im Vergleichsprofil nicht gibt, stehen mit „ohne Vergleichswert“ da und zählen nicht als Änderung. Im Steckbrief einer Sorte führt der Knopf *Änderungen zum Vergleichsprofil* direkt dorthin. Der Reiter *Vergleich* stellt alle Profile eines Materials nebeneinander, mit dem Generic-Wert in eigener Spalte. Nach neuen Exporten lädst du die Datei erneut hoch.

<!--{/section}-->

<!--{section .kap #e8}-->

## 14. Druckordner und Netzlaufwerk

<!--{.lead}-->
Über den Druckordner kommen geslicte Dateien in die App, zum Einplanen (Warteschlange, Projekte) und zum Erfassen ohne Drucker-Verbindung. Unter Linux und Proxmox legt das Installationsskript dafür die Freigabe `druckdateien` an. So verbindest du sie:

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Adresse und Benutzer (`druck`) stehen am Ende der Installation; das Passwort gibt das Skript **nicht** aus, es steht bei Linux und Proxmox in `/etc/default/layerholm` und lässt sich mit `grep SMB_PASSWORD /etc/default/layerholm` anzeigen.
1. Windows-Explorer › *Dieser PC* › *… › Netzlaufwerk verbinden* › Ordner `\\192.168.1.50\druckdateien`.
1. „Verbindung mit anderen Anmeldeinformationen herstellen“ › Benutzer `druck` und Passwort, „Anmeldedaten speichern“.
1. In Bambu Studio: Platte slicen › Pfeil neben *Druckplatte drucken* › *Geslicte Druckplatte exportieren* › aufs Netzlaufwerk in den Ordner `Drucke` (zum Erfassen) oder `Warteschlange` (zum Einplanen).

<!--{div .tip tight}-->
**Zum Drucken brauchst du ihn nicht:** Ist der Drucker verbunden, holt die App die Datei beim Start selbst. Der Druckordner ist nur fürs Planen und für Drucke ohne Verbindung. Dateien nicht umbenennen, die Warteschlange erkennt Drucke am Namen.
<!--{/div}-->

### Ordner im Druckordner

<table class="t">
    <tr><th style="width:38mm">Ordner</th><th>Was damit passiert</th></tr>
    <tr><td><code>Drucke</code></td><td>Druckdateien vom Drucker, Dateien zum Erfassen ohne Drucker-Verbindung (geslicte Platte hierher exportieren) und alles, was „In den Druckordner“ ablegt.</td></tr>
    <tr><td><code>Warteschlange</code></td><td>Geslicte Dateien (<code>.gcode.3mf</code>, <code>.gcode</code>, <code>.bgcode</code>) kommen in die Warteschlange (Reiter <i>Drucker › Warteschlange</i>).</td></tr>
    <tr><td><code>Bibliothek</code></td><td>Modelle (STL, 3MF, OBJ, STEP …) kommen in die Modell-Bibliothek, markiert als <b>NEU</b>. Unterordner wie <code>Bibliothek\Deko</code> werden zum Ordner „Deko“. Gut für MakerWorld-Downloads: Titel, Ersteller und Lizenz stehen in der 3MF. Der Ordner erscheint, sobald die Bibliothek eingeschaltet ist.</td></tr>
  </table>

Aus `Warteschlange` und `Bibliothek` holt die App die Dateien innerhalb einer Minute und nimmt sie aus dem Ordner. Was sie nicht lesen kann, bekommt die Endung `.fehler`. Bei Docker liegen die Ordner unter `data/printfiles`, beim Home-Assistant-Add-on unter `share/layerholm`, unter Windows in `C:\ProgramData\Layerholm\printfiles`.

<!--{/section}-->

<!--{section .kap #e10}-->

## 15. KI einrichten (optional) <span class="adv">für Fortgeschrittene</span>

<!--{div .pair}-->

<figure class="desk"><img src="../booklets/images/desk-set-ai.jpg" alt="Bildschirmfoto (PC): Einstellungen › KI" style="max-height:78mm"><figcaption><span class="chip">PC</span>Einstellungen › KI</figcaption></figure>

<figure class="mob"><img src="../booklets/images/mob-set-ai.jpg" alt="Bildschirmfoto (Handy): Anbieter wählen" style="max-height:78mm"><figcaption><span class="chip m">Handy</span>Anbieter wählen</figcaption></figure>

<!--{/div}-->

<table class="t">
    <tr><th style="width:40mm">Anbieter</th><th>So einrichten</th></tr>
    <tr><td><b>Keine KI</b></td><td>Nichts zu tun. Neue Installationen starten so.</td></tr>
    <tr><td><b>Eigener KI-Server (Ollama, im Heimnetz)</b></td><td>Auf einem Rechner im Heimnetz Ollama installieren, ein Modell laden (z. B. <code>ollama pull qwen2.5:3b-instruct</code>), in Layerholm Adresse (z. B. <code>http://&lt;Adresse-deines-KI-Rechners&gt;:11434</code>) und Modell eintragen. Kostenlos, eine Mail dauert 1–3 Minuten.</td></tr>
    <tr><td><b>Claude (Anthropic-API)</b></td><td>Auf console.anthropic.com ein Konto anlegen, Guthaben aufladen, <b>API-Schlüssel</b> erzeugen und eintragen. Ein kleines, günstiges Modell ist voreingestellt.</td></tr>
    <tr><td><b>OpenAI-kompatibel</b></td><td>Adresse, Modell und Schlüssel des Dienstes (OpenAI, Mistral, Groq, OpenRouter), oder LM Studio auf dem eigenen PC (Adresse <code>http://&lt;PC&gt;:1234/v1</code>, ohne Schlüssel).</td></tr>
  </table>

- *Verbindung testen* prüft Schlüssel und Modell, ohne etwas zu kosten.
- Ein Claude- oder ChatGPT-**Abo reicht nicht**; API-Schlüssel werden nach Nutzung abgerechnet (bei wenigen Mails Cent-Beträge).
- Vor dem Senden entfernt die App Name, Anschrift, E-Mail-Adressen (bis auf die Shop-Domain), Telefonnummern und IBAN aus dem Text. Diese automatische Schwärzung kann nicht jede Angabe sicher erkennen. Willst du das Risiko nicht eingehen, nutze Ollama.
- **Etikett-Fotos** (Funktion „Etikett-Foto“, Standard aus) brauchen eine KI, die Bilder versteht. Bei Ollama ein Bildmodell laden (z. B. `ollama pull qwen2.5vl:3b` oder `gemma3:4b`) und im Feld **Bildmodell** eintragen, leer = das Modell darüber. Claude und OpenAI-kompatible Dienste mit Bildfähigkeit gehen ebenfalls; dann geht das Foto an den Anbieter.
- Preise per KI lesen: abschaltbar unter <span class="ui">Einstellungen › Einkauf &amp; Bestellwesen › Preisprüfung</span>.

<!--{/section}-->

<!--{section .kap #e11}-->

## 16. Strom: Steckdosen, Leerlauf, PV

<!--{div .pair .solo}-->

<figure class="desk"><img src="../booklets/images/desk-set-power.jpg" alt="Bildschirmfoto (PC): Einstellungen › Strom &amp; Steckdosen"><figcaption><span class="chip">PC</span>Einstellungen › Strom &amp; Steckdosen</figcaption></figure>

<!--{/div}-->


<p><span class="ui">Einstellungen › Strom &amp; Steckdosen</span>: eine Steckdose pro Zeile eintragen, speichern, dann <i>↻ Dosen abfragen</i>, je Dose wählen, was dranhängt (Drucker, AMS, anderes Gerät) und noch einmal speichern. Misst eine Dose keinen Strom, steht dort „misst nicht“.</p>

<table class="t">
        <tr><th>Steckdose</th><th>So eintragen</th></tr>
        <tr><td><b>Shelly</b> (Gen2+, auch Leisten, mit oder ohne Messung)</td><td><code>192.168.1.52</code></td></tr>
        <tr><td><b>Tasmota</b> (mit oder ohne Messung)</td><td><code>tasmota:192.168.1.53</code></td></tr>
        <tr><td><b>FRITZ!DECT 200/210</b></td><td><code>fritz</code> (alle Dosen der Box)</td></tr>
        <tr><td><b>Home Assistant</b>, mit Messung</td><td><code>ha:sensor.drucker_leistung</code><br>optional <code>|sensor.drucker_energie</code> und <code>|switch.drucker</code></td></tr>
        <tr><td><b>Home Assistant</b>, nur schalten</td><td><code>ha:switch.drucker</code><br>auch <code>light.</code> und <code>input_boolean.</code></td></tr>
      </table>

⚠ Tasmota, FRITZ!DECT und Home Assistant als Steckdose: Nicht an echtem Gerät geprüft.

- **Zugänge** darunter: FRITZ!Box-Adresse, Benutzer (mit Recht „Smart Home“) und Passwort; Home-Assistant-Adresse und langlebiger Token (HA › Profil › Sicherheit › Token erstellen). **Läuft Layerholm als Home-Assistant-Add-on**, bleiben Adresse und Token leer, das Add-on hat den Zugang schon.
- **Aus Home Assistant wählen:** zeigt oben die Steckdosen mit Leistung in Watt, darunter *Nur schalten, ohne Messung* mit allen übrigen Schaltern.
- **Shelly-Leisten** merkt sich die App an der MAC-Adresse. Ändert sich die IP, findet sie die Leiste wieder und übernimmt die Zuordnung. Trotzdem feste IPs vergeben.



<!--{div .cols}-->

<!--{div}-->

### Steckdose aus Home Assistant statt IP-Adresse

Das geht mit jeder Steckdose, die Home Assistant kennt, egal von welchem Hersteller.

1. Unter **Zugänge** Adresse und Zugangsschlüssel eintragen (Add-on: Felder leer lassen). Die Adresse steht ohne Benutzer und Passwort da und muss direkt antworten, Weiterleitungen folgt die App nicht.
2. **Aus Home Assistant wählen** antippen.
3. Misst die Steckdose Strom, hake sie oben an. Misst sie nicht, öffne *Nur schalten, ohne Messung*, suche ihren Namen und hake sie an.
4. **Übernehmen**, dann **Speichern**.
5. Unter der Liste bei der Dose *Drucker* (oder dein AMS) wählen und wieder speichern.

Ohne Messung schaltet die App die Dose beim Leerlauf, mit dem Telegram-Knopf, dem Notfall-Knopf, dem Rauchmelder und dem Trockner. Watt, Verlauf, Strom beim Trocknen und das Erkennen der AMS-Dose fallen weg. Für die Druckkosten rechnet die App mit der Watt-Angabe des Druckers. Von selbst schaltet sie nur aus, wenn der Drucker gerade seinen Zustand und alle Temperaturen meldet. PrusaLink-Drucker und Drucker ohne Druckbett schaltet sie deshalb nie von selbst ab. Schalten ohne Messung lief bisher nur mit nachgebauten Steckdosen.

### AMS-Dosen zuordnen

Nicht sicher, welches AMS an welcher Dose hängt? Trockne immer nur eine Einheit gleichzeitig. Die App erkennt die Dose, deren Leistung steigt, und meldet „Steckdose erkannt“. Dosen mit anderen Geräten auf „Anderes Gerät“ stellen.

### Leerlauf

<p><span class="ui">Einstellungen › Strom &amp; Steckdosen › Leerlauf</span>: Hinweis nach 30 min ohne Druck mit Knopf „Drucker ausschalten“, oder automatisch aus nach 60 min (ab Werk aus), nie während Druck, Trocknen oder solange ein Heizer heiß ist. PrusaLink-Drucker und Drucker ohne Druckbett schalten nie von selbst ab. Bei unbekanntem Zustand fragt die App vor dem Ausschalten nach. ⚠ Automatisches Ausschalten nach Leerlauf: Nicht an echtem Gerät geprüft.</p>

<!--{/div}-->

<!--{div}-->

### PV-Anlage (Home Assistant)

<p><span class="ui">Einstellungen › Funktionen › PV-Anlage</span> einschalten, dann unter <i>PV-Anlage</i> den Haken <b>Ich habe eine PV-Anlage</b> setzen und eintragen: Einspeisevergütung, HA-Adresse, Token und Sensor für den <b>Netzbezug</b> in Watt (positiv = Strom aus dem Netz; sonst „Vorzeichen umdrehen“). <i>Testen</i> zeigt den Wert. Als Home-Assistant-Add-on Adresse und Token leer lassen.</p>

### Strompreis

<p><span class="ui">Einstellungen › Preise für die Berechnung</span>: Strompreis je kWh. Ab Werk gilt ein Preis. Unter <i>Strompreis nach Zeit</i> wählst du „Nach Uhrzeit“ oder „Aus Home Assistant“. ⚠ Mit einem echten Preis-Sensor nicht geprüft. Verläufe aus der Shelly-Cloud lassen sich unter <i>Strom &amp; Steckdosen</i> importieren.</p>

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e11b}-->

## 17. Anbindungen und Schnittstellen

<!--{.lead}-->
Layerholm gibt seine Werte an andere Programme weiter: als Sensoren an Home Assistant, als Ersatz für einen Spoolman-Server an Klipper, OctoPrint und OrcaSlicer und über weitere Schnittstellen an eigene Skripte.

### Layerholm in Home Assistant

Schalte zuerst unter <span class="ui">Einstellungen › Funktionen</span> „Home Assistant“ ein. Unter <span class="ui">Einstellungen › Home Assistant</span> meldet Layerholm dann Lager, jedes AMS-Fach (Rest, Farbe, Material), Status, Fortschritt und Restzeit je Drucker, fällige Wartung, freien Speicher und Fehler der NAS-Kopie als Sensoren.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Über MQTT (empfohlen):** In Home Assistant unter *Einstellungen › Apps* (ältere Fassungen: *Einstellungen › Add-ons*) den *Mosquitto broker* installieren und starten. Unter *Einstellungen › Personen › Benutzer* einen Benutzer, z. B. „layerholm“, anlegen.
1. In Layerholm Broker-Adresse (die IP von Home Assistant), Port 1883, Benutzer und Passwort eintragen, *An Home Assistant senden* anhaken, *Verbindung testen*, *Speichern*. Mit TLS verschlüsselt Layerholm die Verbindung, prüft aber das Zertifikat des Brokers nicht: Nimm nur einen Broker in deinem Heimnetz.
1. Die Sensoren erscheinen unter *Einstellungen › Geräte &amp; Dienste › MQTT › Layerholm* (z. B. `sensor.layerholm_ams_1_1`).

Ohne Broker geht es auch **direkt** mit Adresse und Token aus *Einstellungen › Strom &amp; Steckdosen* (Kapitel 16; als Add-on ohne Eintrag über den Zugang des Add-ons). Dann gehören die Sensoren zu keinem Gerät und fehlen nach einem Neustart von Home Assistant, bis Layerholm wieder sendet (Standard: jede Minute).

**Statuskarte fürs Dashboard:** <span class="ui">Einstellungen › Home Assistant › Statuskarte für HA</span> erzeugt den Text für eine fertige Karte. In Home Assistant das Dashboard bearbeiten › *Karte hinzufügen* › ganz unten *Manuell* › Text einfügen.

### Spoolman-Schnittstelle (Klipper, OctoPrint, OrcaSlicer)

Programme mit Spoolman-Anbindung können Layerholm statt eines Spoolman-Servers nutzen. Schalte unter <span class="ui">Einstellungen › Funktionen</span> „Spoolman-Schnittstelle“ ein. Setze dann unter <span class="ui">Einstellungen › Spoolman-Schnittstelle</span> das Häkchen <i>Schnittstelle einschalten</i> und speichere. Bei <i>Nur diese Geräte</i> trägst du auf Wunsch bestimmte IP-Adressen ein. Zugriff haben nur Adressen im Heimnetz.

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
- **Klipper/Moonraker:** in `moonraker.conf`: `[spoolman]`, `server: http://192.168.1.50:3000` (Adresse von Layerholm), `sync_rate: 5`; Moonraker neu starten. Rolle setzen mit `SET_ACTIVE_SPOOL ID=12` (Nummer der Rolle in Layerholm).
- **OctoPrint** (Plugin „Spoolman“), **OrcaSlicer** und die Home-Assistant-Integration „Spoolman“: dieselbe Adresse eintragen.
- Gemeldeter Verbrauch wird einmal pro Minute abgebucht (ein Eintrag je Rolle und Tag). Läuft auf demselben Drucker ein Druck, den Layerholm selbst gebucht hat, wird nichts doppelt abgezogen.

<div class="tip"><b>Für Fortgeschrittene, weitere Schnittstellen</b> (jede eine eigene Funktion, Standard aus; verwalten unter <span class="ui">Einstellungen › Datensicherung &amp; Export</span>):
    <ul style="margin:1mm 0 0">
      <li><b>API-Schlüssel und Webhooks:</b> eigene Skripte, Home Assistant oder Node-RED greifen mit einem Schlüssel auf die App zu (neue Schlüssel beginnen mit <code>lh_</code>, ältere mit <code>ds_</code> gelten weiter; nur Heimnetz, Recht „lesen“ oder „schreiben“, nie Einstellungen oder Konten). Webhooks schicken jede Meldung zusätzlich als JSON an eigene Adressen.</li>
      <li><b>KI-Assistent-Schnittstelle (MCP):</b> ein KI-Assistent fragt Lager, Drucker, Warteschlange und Drucke ab, den Einkaufszettel nur mit Schreib-Schlüssel. Dafür braucht es die Funktion „API-Schlüssel und Webhooks“.</li>
      <li><b>Assistenten mit Anmeldung verbinden:</b> du meldest dich an und erlaubst den Zugriff, ohne API-Schlüssel. Du brauchst dafür eine <code>https://</code>-Adresse und ein Admin-Konto. Mit einem echten Assistenten noch nicht erprobt. Schritte im Handbuch, Kapitel 22.</li>
      <li><b>Messwerte für Grafana/Prometheus:</b> Lager-, Druck- und Druckerwerte zum Mitschreiben, nur aus dem Heimnetz und mit eigenem Schlüssel.</li>
    </ul></div>

<!--{/section}-->

<!--{section .kap #e12}-->

## 18. NFC-Aufkleber und Chips <span class="adv">für Fortgeschrittene</span>

- <span class="ui">Einstellungen › Funktionen › NFC-Aufkleber</span> einschalten.
- Beim Drucken der QR-Codes „Mit Aussparung für NFC-Aufkleber“ anhaken (Aufkleber NTAG213/215, Ø 25 mm).
- <span class="ui">Mehr › Etiketten, QR-Deckel &amp; NFC › NFC-Aufkleber lesen und beschreiben</span>: Art wählen (Deckel, Fach oder Sorte) und die Nummer eingeben, beim Antippen des Feldes schlägt die App deine vorhandenen Nummern vor und zeigt, was dazugehört.
- **Android mit Chrome über HTTPS** (Kapitel 12): direkt in der App auf den Aufkleber schreiben. **iPhone oder ohne HTTPS:** Link kopieren und mit der App *NFC Tools* schreiben (Schreiben › Datensatz › URL). Den Aufkleber nicht sperren. Lesen geht danach auf beiden Handys ohne extra App.
- Hitzefeste Deckel (901+): hitzefeste NFC-Tags nehmen; normale Aufkleber vertragen kein Trocknen über ~70 °C.
- Fremde Chips (Bambu-Chip, OpenPrintTag) liest der Funkwellen-Knopf oben in der Titelleiste (Android, HTTPS) oder die Waage; die App fragt einmal, zu welcher Rolle der Chip gehört.

<!--{/section}-->

<!--{section .kap #e14}-->

## 19. Update, Sicherung, Speicherplatz

### Update einspielen

Bei jeder Installationsart gilt: **Die Daten bleiben erhalten**, die App ersetzt nur das Programm; neue Felder ergänzt die App beim Start selbst. **Vorher sichern**, bei Proxmox ein Backup des Containers, sonst das Umzugspaket (<span class="ui">Einstellungen › Datensicherung &amp; Export › Umziehen</span>). Das neue Paket bekommst du auf der GitHub-Seite des Projekts unter „Releases“ (Kapitel 2).

**Neue Versionen finden:** Layerholm fragt zweimal am Tag bei GitHub nach. Gibt es eine neue Version, sehen Admins das Fenster <span class="ui">Update verfügbar</span> mit den Neuerungen. <span class="ui">So installierst du</span> zeigt den Weg für deine Installation, ab Werk installiert Layerholm nichts von selbst. Diese Anleitungen im Fenster sind noch nicht auf echten Installationen geprüft. GitHub sieht dabei deine Internet-Adresse und dass Layerholm fragt. Ausschalten: <span class="ui">Mehr › Status &amp; Updates</span>, Abschnitt <i>Updates</i>, <span class="ui">Suche ausschalten</span>.

**Auf Klick einspielen (Linux, Proxmox und Windows, ab Werk aus):** Getestet ist dieser Weg in einem Proxmox-Container mit Debian 12 und in einer virtuellen Maschine mit Windows 11, noch nicht auf einem Raspberry Pi. Ein kleiner Update-Helfer kann die neue Version für dich einspielen. Richte ihn einmal ein: unter Linux und Proxmox im entpackten Paketordner mit `WITH_UPDATE_HELPER=1 bash layerholm/install.sh` (auf dem Raspberry Pi mit `sudo` davor), unter Windows mit dem Haken „Update-Helfer einrichten“ im Setup. Der Haken unter Windows schaltet <i>Updates auf Klick einspielen</i> in der App gleich mit ein, unter Linux und Proxmox machst du das selbst unter <span class="ui">Einstellungen › Funktionen</span>. <span class="ui">Jetzt installieren</span> fragt dann einmal nach und spielt das Update ein. Der Helfer nimmt nur Dateien mit gültiger Signatur. Er läuft mit allen Rechten auf dem Rechner, die App selbst bekommt keine neuen. Spätere Updates behalten den Helfer. Entfernen: `bash layerholm/install.sh --remove-update-helper`, unter Windows das Setup noch einmal starten und den Haken wegnehmen.

<table class="t">
    <tr><th style="width:34mm">Installation</th><th>So geht das Update</th></tr>
    <tr><td><b>Proxmox-Container</b></td><td>Backup des Containers (<i>Container › Backup › Jetzt sichern</i>). Neues Paket <code>layerholm.tar.gz</code> wie in Kapitel 4 in den Container kopieren, dort:<br><code>cd /root &amp;&amp; tar -xzf layerholm.tar.gz &amp;&amp; bash layerholm/install.sh</code></td></tr>
    <tr><td><b>Raspberry Pi, Debian, Ubuntu</b></td><td>Neues Paket auf den Rechner kopieren, dort, wo es liegt:<br><code>tar -xzf layerholm.tar.gz &amp;&amp; sudo bash layerholm/install.sh</code></td></tr>
    <tr><td><b>Docker</b> (NAS, Container)</td><td>Fertiges Abbild: im Ordner mit der <code>docker-compose.yml</code> <code>docker compose pull &amp;&amp; docker compose up -d</code> (Laden noch nicht geprüft). Selbst bauen: neues Paket in den Ordner kopieren, in dem der bisherige Ordner <code>layerholm</code> liegt, dann:<br><code>tar -xzf layerholm.tar.gz &amp;&amp; cd layerholm &amp;&amp; docker compose up -d --build</code><br>Der Datenordner bleibt dabei unangetastet. Hast du schon einen Ordner <code>daten</code>, trage in der neuen <code>docker-compose.yml</code> <code>./daten:/data</code> ein; du musst nichts umbenennen. Prüfen: <code>docker compose logs | grep "läuft auf"</code> zeigt die neue Version. Synology: im <i>Container Manager</i> das Projekt anhalten, Dateien ersetzen, <i>Erstellen</i> (Build) und starten.</td></tr>
    <tr><td><b>Home-Assistant-Add-on</b></td><td>Neues Paket <code>layerholm-ha-addon.tar.gz</code> am PC entpacken und den Ordner <code>layerholm</code> nach <code>\\&lt;HA-IP&gt;\addons</code> kopieren (vorhandene Dateien ersetzen). <i>Einstellungen › Apps › App installieren › ⋮ › Nach Updates suchen</i> (ältere Fassungen: <i>Einstellungen › Add-ons › Add-on-Store</i>), dann auf der Add-on-Seite <b>Aktualisieren</b>. Erscheint kein Knopf: auf der Add-on-Seite <i>⋮ › Neu bauen</i>. Home Assistant legt vor dem Update auf Wunsch selbst eine Sicherung an.</td></tr>
    <tr><td><b>Windows</b></td><td>Neues <code>Layerholm-Setup.exe</code> erneut ausführen, oder mit dem Update-Helfer auf Klick (siehe oben). Es hält den Dienst an, ersetzt das Programm und startet Layerholm wieder. Daten und Einstellungen bleiben im Datenordner (Standard <code>C:\ProgramData\Layerholm</code>).<br><span class="small">Ohne Installation (<code>start-windows.cmd</code>): Fenster schließen, neues Paket entpacken, den Ordner <code>layerholm</code> über den alten kopieren und wieder <code>start-windows.cmd</code> starten, die Daten liegen dort unter <code>%LOCALAPPDATA%\Layerholm</code>.</span></td></tr>
  </table>

Danach die App am Handy einmal schließen und neu öffnen. Welche Version läuft, steht unten in den *Einstellungen* (siehe unten).

### Update unter Windows, Schritt für Schritt

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Sichere zuerst: <span class="ui">Einstellungen › Datensicherung &amp; Export › Umziehen</span>.
1. Klick im Fenster <span class="ui">Update verfügbar</span> auf <span class="ui">So installierst du</span>, dann auf <span class="ui">Setup herunterladen</span>.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-update.jpg" alt="Bildschirmfoto (PC): Fenster Update verfügbar" style="max-height:62mm"><figcaption><span class="chip">PC</span>Layerholm meldet die neue Version (Beispiel)</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-step-update-windows.jpg" alt="Bildschirmfoto (PC): Anleitung für das Update unter Windows" style="max-height:62mm"><figcaption><span class="chip">PC</span>Hier lädst du das Setup</figcaption></figure>

<!--{/div}-->

<ol start="3" style="padding-left:5mm;margin:0 0 2mm">
    <li>Starte <b>Layerholm-Setup.exe</b>, bestätige die Frage von Windows mit <b>Ja</b> und klick dich mit <b>Weiter</b> durch. Das Setup kennt deine bisherigen Angaben, du änderst nichts.</li>
    <li>Willst du künftige Updates per Klick in der App einspielen? Setz auf der Seite <i>Zusätzliche Aufgaben</i> den Haken bei <b>Update-Helfer einrichten</b>.</li>
    <li>Auf der Seite <i>Bereit zur Installation</i> steht „(übernommen)“ hinter deinen bisherigen Werten. Klick auf <b>Installieren</b>, am Ende auf <b>Fertigstellen</b>.</li>
</ol>

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/win-setup-helper.png" alt="Bildschirmfoto (PC): Setup, Seite Zusätzliche Aufgaben mit Update-Helfer" style="max-height:62mm"><figcaption><span class="chip">PC</span>Der Haken für den Update-Helfer</figcaption></figure>

<figure class="desk"><img src="../booklets/images/win-setup-update.png" alt="Bildschirmfoto (PC): Setup beim Update, Seite Bereit zur Installation" style="max-height:62mm"><figcaption><span class="chip">PC</span>Beim Update: deine Werte sind übernommen</figcaption></figure>

<!--{/div}-->

**Beim nächsten Mal mit einem Klick:** Hast du den Update-Helfer eingerichtet, zeigt das Fenster <span class="ui">Jetzt installieren</span>. Layerholm fragt einmal nach. Mit <span class="ui">Update starten</span> sichert es die Datenbank und spielt die neue Version ein. Die App ist dabei ein paar Minuten weg.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-step-update-click.jpg" alt="Bildschirmfoto (PC): Rückfrage vor dem Update per Klick" style="max-height:62mm"><figcaption><span class="chip">PC</span>Rückfrage vor dem Update per Klick</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-step-status.jpg" alt="Bildschirmfoto (PC): Status und Updates" style="max-height:62mm"><figcaption><span class="chip">PC</span>„Status &amp; Updates“ zeigt die laufende Version</figcaption></figure>

<!--{/div}-->

### Was beim Update passiert

Das Skript kopiert die neue Fassung erst daneben und tauscht dann; geht dabei etwas schief, holt es die alte Fassung selbst zurück. Das gilt auch, wenn die Verbindung abreißt, du den Dienst anhältst oder der Datenträger voll ist. Unter Linux steht, was das Skript in dieser Zeit meldet, in `/var/log/layerholm-install.log`. Nach einem Stromausfall oder beendeten Prozess gehst du selbst zurück (siehe „Rückweg“). Beim ersten Start der neuen Fassung sichert die App den Stand vorher als `before-update-<vorige Fassung>.db` (höchstens zwei, längstens 90 Tage; in der Sicherungsliste „Stand vorher“). **Rückweg:** Läuft die neue Fassung nicht gut, gib unter Linux und Proxmox im entpackten Paketordner `bash layerholm/install.sh --rollback` ein. Der Befehl holt sofort die vorige Fassung zurück, deine Daten bleiben. Passt die Datenbank danach nicht, spiele unter *Datensicherung* den Stand vorher zurück. Verlangt das Skript eine Bestätigung, lies zuerst die Warnung und gib dann `bash layerholm/install.sh --rollback --yes` ein. Damit geht auch der Datenstand zurück, und alles, was du seit dem Update eingetragen hast, geht verloren. Rechnungen, Zahlungen, Mahnungen, Rechnungsnummern und seit dem Update eingeladene Gast-Konten bleiben. Den jetzigen Stand legt das Skript vorher als `before-rollback-…` ab (nach einem Rückweg auf eine ältere Fassung heißt die Datei `vorher-rueckweg-…`). Unter Windows: Startmenü, Eintrag **Layerholm Vorige Fassung wiederherstellen**. Docker und Home Assistant: die Schritte stehen in `layerholm/INSTALLATION.md`, Abschnitte „Zurück zur vorigen Fassung“.

<!--{div .cols}-->

<!--{div}-->

### Sicherung

- **Proxmox:** *Rechenzentrum › Backup › Hinzufügen*, den Container täglich sichern.
- **Umzugspaket:** alles in einer Datei, auch für eine neue Installation (unten, „Umziehen“).
- **App:** jede Nacht ein Sicherungspaket (Datenbank, Kaufbelege, eigene Grafiken), behalten nach Stufen, Vorgabe 7 Tage, 4 Wochen, 12 Monate (<span class="ui">Einstellungen › Datensicherung &amp; Export</span>: herunterladen, *Jetzt sichern* oder *Zurückspielen*). *Jetzt sichern* ersetzt das heutige Paket; das bisherige bleibt als `layerholm-JJJJ-MM-TT-HHMM.tar`. *Zurückspielen* sichert vorher den Stand davor und **behält** Konten, Zugänge, Rechnungen mit Zahlungen und Mahnungen sowie Projekte und Kunden mit Rechnung; gelöschte Gäste und anonymisierte Kunden bleiben gelöscht. Fotos und Clips kommen einmal pro Woche in ein eigenes **Medienpaket** (mit NAS-Kopie bleibt lokal nur das neueste); wiederherstellen: erst die Sicherung, dann das Medienpaket.
- **Komplettsicherung aufs NAS** (Standard aus): alles samt Bibliothek, Druckarchiv und Zeitraffer nach eigenem Zeitplan. Bei einer frischen Installation lässt sie sich im Willkommen-Bildschirm direkt vom NAS einspielen.
- **Verschlüsseln:** <span class="ui">Einstellungen › Datensicherung &amp; Export</span>: Passwort festlegen (mindestens 10 Zeichen), danach erscheint **einmal** ein Wiederherstellungscode zum Ausdrucken. Der Schritt im Assistenten lässt sich überspringen, dann liegen die Pakete im Klartext. **Passwort und Wiederherstellungscode weg = Sicherung weg.** Bewahre beides getrennt von Layerholm auf. **Was schon da ist, bleibt offen:** Pakete und `before-…`-Dateien (früher `vorher-…`) von vor dem Einschalten bleiben unverschlüsselt liegen, im Ordner `backups` des Datenordners (Linux `/var/lib/layerholm/backups`, Windows `C:\ProgramData\Layerholm\backups`, Docker `data/backups`) und auf dem NAS-Ziel. Nach dem Einschalten zeigt *Datensicherung* im Abschnitt Verschlüsselung, wie viele unverschlüsselte Pakete noch im Ordner `backups` liegen (Anzahl, Größe, ältestes Datum). Der Knopf „Unverschlüsselte Pakete löschen“ entfernt sie nach einer Rückfrage; er löscht nur Pakete von Layerholm im Ordner `backups`, nie verschlüsselte, nie das Belegarchiv, und lässt Stände für den Rückweg und das einzige Medienpaket liegen. Auf dem NAS-Ziel löschst du selbst. Die Liste unter *Datensicherung* markiert sie mit „NICHT verschlüsselt“. Das Belegarchiv (Belege, Rechnungen, Kunden-CSV) bleibt immer unverschlüsselt; die Seite nennt seinen Ort.
- **Aufräumen mit Auswahl:** <span class="ui">Einstellungen › Speicherplatz</span>, je Art eine Liste mit Häkchen; gelöscht wird nur, was du wählst.
- **Papierkorb:** Gelöschtes bleibt 30 Tage.

<!--{/div}-->

<!--{div}-->

### Wo liegen die Daten?

- **Proxmox, Raspberry Pi, Debian, Ubuntu:** `/var/lib/layerholm/`
- **Docker:** Datenordner `data` neben der `docker-compose.yml` (bei einer älteren Installation `daten`)
- **Home Assistant:** im Add-on (in jeder HA-Sicherung, ohne die eigenen Sicherungen der App), Druckdateien in `share/layerholm`
- **Windows (Setup):** beim Setup gewählt, Standard `C:\ProgramData\Layerholm`. Die Modell-Bibliothek darin öffnet der Startmenü-Eintrag „Layerholm Bibliothek (Modelle)“.
- **Windows ohne Installation** (`start-windows.cmd`): Standard `%LOCALAPPDATA%\Layerholm`, siehe `installation.json`

<!--{/div}-->

<!--{/div}-->

### Kopie auf NAS / Netzlaufwerk

Die Sicherungen der App liegen im Container. Fällt der Proxmox-Rechner aus, sind sie weg. Unter <span class="ui">Einstellungen › Datensicherung &amp; Export › Kopie auf Netzlaufwerk / NAS</span> legt die App jede nächtliche Sicherung zusätzlich woanders ab:

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Jede Nacht eine Kopie ablegen** anhaken.
1. **Ziel:** eine Freigabe wie `\\nas\backup\layerholm` (Windows-PC oder NAS), Benutzer und Passwort mit Schreibrecht eintragen, Domäne meist leer. Oder ein Ordner im Container wie `/mnt/backup`, wenn ihn Proxmox dort einhängt. Den Unterordner (hier `layerholm`) legt die App an, den Zielordner selbst legt sie nie an, der muss schon da sein.
1. *Verbindung testen* (legt den Ordner an und schreibt eine Testdatei), dann *Jetzt kopieren*.

Unter den Knöpfen steht, wann zuletzt kopiert wurde. Klappt es nachts nicht, kommt die Meldung „Sicherung auf dem Netzlaufwerk fehlgeschlagen“. Kopiert werden die nächtliche Sicherung (Datenbank, Kaufbelege) und das neueste Medienpaket mit Fotos und Clips. Bibliothek und Druckarchiv sichert die Komplettsicherung. Wie viele Kopien auf dem NAS bleiben, stellst du bei der Aufbewahrung ein (Stufen: Tage, Wochen, Monate). Für Freigaben nutzt die App `smbclient`, das `install.sh` mitinstalliert. Das Passwort bleibt auf deinem Layerholm-Rechner. Spielst du eine Sicherung von einem anderen Gerät zurück, ist die NAS-Kopie danach aus, bis du sie wieder einschaltest.

<!--{div .pair style="grid-template-columns:1fr 1fr"}-->

<figure class="desk"><img src="../booklets/images/desk-step-backup-now.jpg" alt="Bildschirmfoto (PC): Liste der Sicherungspakete" style="max-height:62mm"><figcaption><span class="chip">PC</span>Datensicherung mit „Jetzt sichern“</figcaption></figure>

<figure class="desk"><img src="../booklets/images/desk-step-backup-nas.jpg" alt="Bildschirmfoto (PC): Ziel auf dem Netzlaufwerk" style="max-height:62mm"><figcaption><span class="chip">PC</span>Das Ziel auf dem NAS</figcaption></figure>

<!--{/div}-->

### Aufbewahrung und Belegarchiv

<!--{div .tip tight}-->
**Deine Verantwortung:** Für die Sicherung und die ordnungsgemäße Aufbewahrung deiner Daten und Belege bist du selbst verantwortlich. Rechnungen und Buchungsbelege sind in Deutschland in der Regel **8 Jahre**, Bücher, Aufzeichnungen und Jahresabschlüsse **10 Jahre** unverändert und lesbar aufzubewahren, frag im Zweifel deine Steuerberatung. Die App hilft dabei, ersetzt das aber nicht. Keine Rechtsberatung.
<!--{/div}-->

Schreibst du Rechnungen, kannst du mit der Funktion **Belegarchiv** (<span class="ui">Einstellungen › Funktionen</span>, Standard aus) jeden Beleg zusätzlich als Datei aufs NAS legen. Einrichten unter <span class="ui">Einstellungen › Datensicherung &amp; Export › Aufbewahrung und Belegarchiv</span> (nur Admin):

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Ziel:** „wie die NAS-Kopie“ (gleiche Freigabe, gleiche Zugangsdaten) oder ein eigenes Ziel, Freigabe `\\nas\buchhaltung\layerholm` mit Benutzer/Passwort oder ein eingehängter Ordner wie `/mnt/belege`.
1. **Belege, wann:** nach jedem neuen Beleg (Vorgabe), täglich oder wöchentlich zur gewählten Uhrzeit, oder nur von Hand. Abgelegt werden Rechnung, Storno, Gutschrift und Mahnung als PDF und, je nach E-Rechnungs-Format, als XRechnung bzw. ZUGFeRD-PDF in `Belege\Jahr\`. Schon vorhandene Dateien werden nie überschrieben; weicht der Inhalt ab, kommt eine Meldung.
1. **Kundendaten, wann und wie viele:** täglich oder wöchentlich; Kunden, Projekte mit Kunde und Rechnungsausgangsbuch als CSV in `Kundendaten\Datum_Uhrzeit\`. **Stände behalten** (Vorgabe 8): ältere eigene Stände löscht die App, weil Kundendaten aus Datenschutzgründen nicht unbegrenzt liegen sollen.
1. *Verbindung testen*, dann *Jetzt sichern*. Fehler kommen als Benachrichtigung „Belegarchiv“; der Stand steht auch unter <span class="ui">Mehr › Status &amp; Updates</span>.

### Umziehen: Daten in eine neue Installation übernehmen

Erst mal zum Ausprobieren installiert (z. B. unter Windows oder in Docker) und jetzt soll es richtig laufen? Oder neuer Rechner, anderer Container? Alles, was du eingetragen hast, kommt mit, **auch die Benutzerkonten**. Nur Papierkorb und Änderungsprotokoll bleiben zurück. Hol vorher aus dem Papierkorb zurück, was du noch brauchst.

<!--{div .cols}-->

<!--{div}-->

<h3 style="margin-top:0">1. In der alten Installation</h3>

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. <span class="ui">Einstellungen › Datensicherung &amp; Export › Umziehen</span>
1. **Umzugspaket herunterladen:** eine Datei `layerholm-migration-JJJJ-MM-TT.tar` mit Datenbank (Konten, Einstellungen, Drucker, Lager, Drucke, Kosten …), Modell-Bibliothek, Druckarchiv, Warteschlange und Fotos.
1. Die Datei auf dem PC speichern. Mit großer Bibliothek kann sie einige GB groß sein; *Nur Datenbank* ist klein (ohne die Dateien).

<!--{/div}-->

<!--{div}-->

<h3 style="margin-top:0">2. In der neuen Installation</h3>

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. Layerholm wie in Kapitel 2, 4 oder 5 installieren und die Adresse öffnen.
1. **Lege im Willkommen-Bildschirm kein Konto an.** Wähle unten **Daten einspielen** und dann die Datei. Die App fragt vorher nach dem Einrichtungscode.
1. Nach „Daten übernommen“ mit dem **bisherigen Namen und Passwort** anmelden.

<!--{/div}-->

<!--{/div}-->

- Läuft die neue Installation schon mit Konto: <span class="ui">Einstellungen › Datensicherung &amp; Export › Umzugspaket einspielen</span> (nur Admin). Das ist kein vollständiger Umzug. **Es bleiben**, wie sie in der Installation sind: Konten, Passwörter und API-Schlüssel, Rechnungen, Zahlungen und Mahnungen (die Rechnungsnummern laufen weiter), Projekte und Kunden mit einer Rechnung, die Gäste des Gast-Zugangs sowie Schlüssel und Zugangsdaten (Telegram, Home Assistant, NAS, Mail-Server, KI-Adresse) samt dem Schlüssel der Verschlüsselung. **Aus dem Paket kommt alles Übrige** und ersetzt, was dort stand: Drucker, Lager, Drucke, Kosten und die übrigen Einstellungen, dazu die Dateien (Bibliothek, Archiv, Warteschlange, Fotos). Danach müssen sich alle neu anmelden. Der Stand davor wird vorher gesichert. **Für einen vollständigen Umzug mit Konten und Rechnungen** installierst du frisch und spielst unter *Willkommen › Daten einspielen* ein.
- Eine einzelne Datenbank-Sicherung (`.db`, z. B. eine nächtliche Kopie vom NAS) lässt sich genauso einspielen.
- Eigene Etiketten-Clips, Zeitraffer und die Dateien im Druckordner (unter Linux die Freigabe `druckdateien`) sind nicht im Paket. Kopier sie bei Bedarf selbst.
- Die alte Installation danach abschalten, sonst verbinden sich beide mit den Druckern und buchen Drucke doppelt. Neue Adresse? Schon gedruckte QR-Deckel zeigen weiter auf die alte, der Scanner in der App liest sie trotzdem. Die Adresse für neue Codes stellst du unter *Einstellungen › Lager › QR-Codes und NFC* ein.
- Das Paket enthält auch Zugangsdaten (Drucker-Zugangscodes, Telegram, Passwörter für die NAS-Kopie). Bewahre es sicher auf und gib es nicht weiter.

### Welche Version läuft? Läuft alles?

<p><span class="ui">Mehr › Status &amp; Updates</span> zeigt alle Dienste mit grünem Haken oder rotem Kreuz (Drucker, Sicherung, NAS-Kopie, Freigabe, Benachrichtigungen …) und den freien Platz je Laufwerk; dort gibt es auch <i>Was ist neu?</i>. Unten in den <i>Einstellungen</i> und in der <i>Hilfe</i> steht die Version (Datum und Kennung des Pakets), ebenso am Ende von <code>install.sh</code>. So siehst du, ob ein Update angekommen ist.</p>

### Speicherplatz: Schutz vor voller Platte

Läuft die Platte voll, kann im schlimmsten Fall die Datenbank beschädigt werden. Deshalb prüft die App **stündlich** den freien Platz (<span class="ui">Einstellungen › Speicherplatz</span> zeigt, was wie viel braucht):

<table class="t">
    <tr><th style="width:36mm">Stufe</th><th>Was passiert</th></tr>
    <tr><td><b>Knapp</b><br><span class="small">unter 1000 MB frei</span></td><td>Meldung aufs Handy. Die App räumt selbst auf: Dateien im Druckordner, die älter als 30 Tage sind und schon im Archiv liegen; das Archiv über der Höchstgröße (Standard 2000 MB, älteste zuerst). Die Kopie im Druckordner entfernt die App nach 30 Tagen auch ohne Platzmangel, im Archiv bleibt die Datei.</td></tr>
    <tr><td><b>Fast voll</b><br><span class="small">unter 300 MB frei</span></td><td>Keine neuen Druckdateien vom Drucker, keine Uploads, Kamerafotos und Archivkopien mehr; die nächtliche Sicherung wird übersprungen. <b>Drucke werden weiter gebucht.</b> Notfalls räumt die App in dieser Reihenfolge: Zwischendateien, ältere „Stand vorher“, ältere Medienpakete und Nachtsicherungen (die neuesten bleiben), zuletzt Kamerafotos älter als 180 Tage, die Datenbank wird nie angefasst.</td></tr>
  </table>

„Warnen ab weniger als“, „Mindestens frei halten“ und die Höchstgröße des Archivs stellst du selbst ein. Die Fristen von 30 und 180 Tagen sind fest. *Jetzt aufräumen* startet das Aufräumen sofort.

### Festplatte des Containers in Proxmox vergrößern

Dauerhaft hilft nur mehr Platz. Bei einem Container (LXC) geht das im laufenden Betrieb, ohne Neustart; das Dateisystem wächst automatisch mit.

<!--{div .cols}-->

<!--{div}-->

<!--{style="margin-top:0"}-->
### In der Proxmox-Oberfläche

<!--{style="padding-left:5mm;margin:0 0 2mm"}-->
1. **Vorher prüfen, ob der Speicher Platz hat:** links unter dem Knoten den Speicher anklicken, auf dem der Container liegt (meist *local-lvm*) › *Übersicht*. Dort muss mehr frei sein, als du dazugeben willst.
1. **Backup machen** (Container › *Backup › Jetzt sichern*).
1. Den Container anklicken (z. B. *102 (layerholm)*) › *Ressourcen*.
1. Die Zeile **Root-Disk** (`rootfs`) markieren › oben *Volume-Aktion › Größe ändern* (bei älteren Versionen *Disk-Aktion › Größe ändern*).
1. Bei **Größenzuwachs (GiB)** eintragen, wie viel **dazukommen** soll, z. B. `4` für 4 GB mehr, nicht die neue Gesamtgröße. *Größe ändern*.
1. Fertig. In der Zeile Root-Disk steht die neue Größe; in Layerholm unter <span class="ui">Einstellungen › Speicherplatz</span> zeigt der Balken nach einem Neuladen den freien Platz.

<!--{/div}-->

<!--{div}-->

<!--{style="margin-top:0"}-->
### Oder in der Proxmox-Shell

Knoten › *Shell*, `102` durch die eigene CT-ID ersetzen:

```
pct resize 102 rootfs +4G
```

Prüfen im Container (`pct enter 102`):

```
df -h /
```

Die Zeile `/` zeigt Größe, Belegung und freien Platz.

<!--{div .tip .warn tight}-->
**Nur vergrößern:** Verkleinern geht bei Containern nicht über die Oberfläche. Lieber in kleinen Schritten (z. B. +4 GB) erweitern.
<!--{/div}-->

<!--{.small style="color:var(--muted)"}-->
Läuft Layerholm in einer **virtuellen Maschine** statt einem Container: dort *Hardware › Festplatte › Disk-Aktion › Größe ändern*, danach muss in der VM noch Partition und Dateisystem vergrößert werden (z. B. `growpart /dev/sda 1` und `resize2fs /dev/sda1`).

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e14b}-->

## 20. Modell-Bibliothek: Ablageort und NAS-Ordner

Unter <span class="ui">Einstellungen › Modell-Bibliothek</span> legst du fest, wo die Bibliothek ihre Dateien ablegt, und bindest eine vorhandene Sammlung ein:

- **Ablageort ändern:** trage den neuen Ordner ein und tippe auf *Umziehen*. Layerholm kopiert alles dorthin, prüft es und löscht danach die alten Modell-Ordner.
- **Verknüpfen:** ein Ordner mit deiner Sammlung bleibt, wo er ist; Layerholm liest ihn alle 10 Minuten ein (neue Dateien erscheinen, gelöschte verschwinden). Unterordner werden zu Ordnern in der Bibliothek. Achtung: Ein Modell aus einem verknüpften Ordner in der App zu löschen, löscht auch die Datei dort.
- **Übernehmen:** einmalig in die Bibliothek kopieren. Danach unabhängig vom Original.

**Unter Windows** geht jeder Ordner direkt, auch ein anderes Laufwerk oder `\\nas\freigabe`. In einem **Container** sieht Layerholm nur Ordner, die dort eingehängt sind.

### Proxmox-Container: NAS-Ordner einhängen

In der Proxmox-Shell (Knoten › *Shell*); `NAS`, `3d-modelle`, `BENUTZER`, `PASSWORT` und `102` anpassen:

```
printf 'username=BENUTZER\npassword=PASSWORT\n' > /root/.smb-nas && chmod 600 /root/.smb-nas
mkdir -p /mnt/nas-modelle
U=$(pct exec 102 -- id -u layerholm); G=$(pct exec 102 -- id -g layerholm)
O="credentials=/root/.smb-nas,uid=$((100000+U)),gid=$((100000+G)),iocharset=utf8,_netdev,nofail"
echo "//NAS/3d-modelle /mnt/nas-modelle cifs $O 0 0" >> /etc/fstab
mount /mnt/nas-modelle
pct set 102 -mp0 /mnt/nas-modelle,mp=/mnt/modelle
pct reboot 102
```

Danach in Layerholm `/mnt/modelle` verknüpfen oder als Ablageort wählen. Die Proxmox-Sicherung des Containers enthält eingehängte Ordner nicht, denn die Dateien liegen auf dem NAS.

<!--{div .cols}-->

<!--{div}-->

<!--{style="margin-top:0"}-->
### Docker

In der `docker-compose.yml` unter `volumes` ergänzen, z. B.

```
    volumes:
      - ./data:/data
      - /volume1/3d-modelle:/modelle
```

`docker compose up -d`, dann in Layerholm `/modelle` angeben.

<!--{/div}-->

<!--{div}-->

<!--{style="margin-top:0"}-->
### Home Assistant

*Einstellungen › System › Speicher › Netzwerkspeicher hinzufügen*, Verwendung **„Share“**, Name z. B. `modelle`. In Layerholm dann `/share/modelle` angeben.

<!--{/div}-->

<!--{/div}-->

<!--{/section}-->

<!--{section .kap #e15}-->

## 21. Fehlersuche und Befehle <span class="adv">für Fortgeschrittene</span>

<table class="t">
    <tr><th style="width:55mm">Problem</th><th>Lösung</th></tr>
    <tr><td>App nicht erreichbar</td><td><code>:3000</code> hinter der Adresse vergessen (ohne Caddy nötig)? Läuft der Container? Im Container <code>systemctl status layerholm</code>; letzte Meldungen mit <code>journalctl -u layerholm -n 50</code> (zeigt das Protokoll des Dienstes).</td></tr>
    <tr><td>Drucker „lehnt ab“</td><td>Zugangscode prüfen (er ändert sich, wenn du ihn am Drucker neu erzeugst); je nach Firmware zusätzlich LAN-Modus mit Entwicklermodus einschalten (Kapitel 7).</td></tr>
    <tr><td>Bambu „verbunden, aber keine Daten“</td><td>Die Seriennummer stimmt nicht. Vergleiche sie in den Einstellungen mit der am Drucker.</td></tr>
    <tr><td>Zeitraffer ohne Video</td><td><span class="ui">Einstellungen › Drucker &amp; AMS</span> nennt beim Zeitraffer den Grund und den Ordner mit den Bildern. Meist fehlt <code>ffmpeg</code> oder die Platte ist voll.</td></tr>
    <tr><td>Drucker „antwortet nicht“</td><td>IP geändert? Feste IP im Router vergeben, in der App korrigieren.</td></tr>
    <tr><td>Kein Kamerabild</td><td>LAN-Liveview am Drucker an? Außer bei A1, A1 mini, P1P und P1S: unter Linux <code>apt install -y ffmpeg</code> (Docker und Add-on: schon enthalten; Windows: ffmpeg selbst installieren).</td></tr>
    <tr><td>Druck nicht automatisch gebucht</td><td>Unter <i>Drucker › Druck erfassen</i> (oben, „Vom Drucker“) steht auf der Karte der Grund (z. B. keine passende Rolle, Druckdatei nicht geholt, automatisch buchen aus), oft mit Knopf zur Lösung (Handbuch, Kapitel 9).</td></tr>
    <tr><td>Keine Meldungen</td><td><i>Testnachricht senden</i>; bei Telegram vorher dem Bot schreiben und <i>Chat finden</i>; Ruhezeit prüfen.</td></tr>
    <tr><td>Steckdose zeigt nichts</td><td>IP/Eintrag prüfen, <i>↻ Dosen abfragen</i>; FRITZ!Box-Benutzer braucht das Recht „Smart Home“.</td></tr>
    <tr><td>Meldung „Speicher fast voll“</td><td><span class="ui">Einstellungen › Speicherplatz</span> ansehen, aufräumen, Archiv-Höchstgröße senken oder die Platte des Containers vergrößern.</td></tr>
    <tr><td>Hinter einem Reverse-Proxy: Zu Hause geht es, von unterwegs meldet Layerholm einen unbekannten Reverse-Proxy</td><td>Adresse des Proxys unter <span class="ui">Einstellungen › Konto &amp; Benutzer › Zugriff von außen</span> eintragen (Kapitel 11, „Reverse-Proxy auf einem anderen Gerät“).</td></tr>
    <tr><td>App startet leer mit Einrichtungsseite, obwohl Daten da waren</td><td>Die Datenbank war beschädigt; die App hat sie als <code>layerholm.corrupt-&lt;Zeit&gt;.db</code> beiseitegelegt (gelöscht wird nichts). Lege kein neues Konto an. Wähle <i>Daten einspielen</i> und die neueste Sicherung.</td></tr>
    <tr><td>Windows: Handy erreicht die App nicht</td><td>Netzwerkprofil steht auf „Öffentlich“, auf <i>Privates Netzwerk</i> stellen (Kapitel 5); Firewall-Frage mit „private Netzwerke“ bestätigen.</td></tr>
    <tr><td>Handy zeigt alte Version</td><td>App schließen und neu öffnen; im Browser neu laden.</td></tr>
  </table>

### Nützliche Befehle im Container

```
systemctl status layerholm      # läuft es?
journalctl -u layerholm -n 50   # letzte Meldungen / Fehler
systemctl restart layerholm     # neu starten
systemctl reload caddy           # nur mit Caddy: nach Änderung an /etc/caddy/Caddyfile
```

### Notfälle: Zugang verloren

**Passwort vergessen und kein Admin mehr da:** Der Befehl löscht nur die Konten, keine Daten. Unter Linux und Docker zeigt er einen neuen **Einrichtungscode**. Schreib ihn ab, öffne die App, gib ihn ein und leg ein neues Admin-Konto an. Ein älterer Code aus `docker logs` gilt nicht mehr. **Proxmox, Raspberry Pi, Linux**, im Container bzw. auf dem Rechner:

```
set -a; . /etc/default/layerholm; set +a
runuser -u layerholm -- node /opt/layerholm/server.js --reset-password
```

**Docker:** im Ordner mit der `docker-compose.yml`:

```
docker compose exec layerholm node server.js --reset-password
```

API-Schlüssel gelten danach weiter. Willst du sie widerrufen, hänge `--revoke-api-keys` an.

<!--{.small}-->
Windows und Home Assistant: Ein anderer Admin setzt das Passwort unter *Konto &amp; Benutzer* neu. Ohne Admin, unter Windows: PowerShell als Administrator, `Stop-Service Layerholm`, `$env:DATA_DIR = 'C:\ProgramData\Layerholm'`, `& 'C:\Program Files\Layerholm\runtime\node.exe' 'C:\Program Files\Layerholm\app\server.js' --reset-password`, `Start-Service Layerholm`. Im Add-on: `docker exec -it $(docker ps -qf 'name=_layerholm$') node server.js --reset-password`, danach das Add-on neu starten. Beide Wege sind noch nicht geprüft.

**Handy mit der Authenticator-App verloren:** Zuerst mit einem **Ersatzcode** anmelden (statt des 6-stelligen Codes). Ein anderer Admin kann unter <span class="ui">Konto &amp; Benutzer</span> beim betroffenen Konto „Zwei-Faktor-Anmeldung zurücksetzen“ anhaken. Ist niemand mehr da, im Container (schaltet 2FA für alle ab, löscht alle Passkeys und sperrt den Zugriff von außen wieder):

```
set -a; . /etc/default/layerholm; set +a
runuser -u layerholm -- node /opt/layerholm/server.js --reset-2fa
```

<!--{div .together}-->

**Verschlüsselung der Sicherungen lässt sich nicht öffnen (Schlüssel unbrauchbar):** Layerholm schreibt dann keine Sicherung. Meist reicht die Oberfläche: <span class="ui">Einstellungen › Datensicherung &amp; Export</span>, Verschlüsselung neu einrichten oder bewusst ausschalten. Startet Layerholm nach einem Update nicht mehr und nennt in der Meldung `--encryption-off`, schaltest du sie im Container aus. Der Befehl wirkt nur bei unbrauchbarem Schlüssel:

```
systemctl stop layerholm
set -a; . /etc/default/layerholm; set +a
runuser -u layerholm -- node /opt/layerholm/server.js --encryption-off
systemctl start layerholm
```

<!--{/div}-->

Docker: `docker compose run --rm -e GATEWAY_ENABLED=0 layerholm node server.js --encryption-off`, danach `docker compose up -d`. Windows: PowerShell als Administrator, `Stop-Service Layerholm`, `$env:DATA_DIR = 'C:\ProgramData\Layerholm'`, dann `& 'C:\Program Files\Layerholm\runtime\node.exe' 'C:\Program Files\Layerholm\app\server.js' --encryption-off` und `Start-Service Layerholm`. Home Assistant: im Container des Add-ons `docker exec -it $(docker ps -qf 'name=_layerholm$') node server.js --encryption-off` (noch nicht geprüft), danach das Add-on neu starten. Neue Sicherungen liegen danach im Klartext. Richte die Verschlüsselung in der Oberfläche neu ein.

<!--{/section}-->

<!--{section .kap #e13}-->

## Anhang. Waage (ESP32) <span class="adv">läuft</span>

<!--{.lead}-->
Für Bastler: Eine selbstgebaute Waage mit ESP32, Display, Wägezelle und NFC-Leser schickt Gewicht und Chip an die App; die App zieht die Leerspule ab und zeigt Rolle und Rest auf dem Display. Beim Entwickler hat die Waage mit Firmware (dem Programm der Waage) 2.7 gewogen und gebucht. Mit Firmware 2.8 wiegt er dort Rollen ohne Chip. Das Wiegen mit Chip hat er mit 2.8 noch nicht geprüft.

- <span class="ui">Einstellungen › Funktionen › Waage (ESP32)</span> einschalten. Unter <span class="ui">Einstellungen › Waage</span> steht der **Schlüssel für die Waage**, den die Waage mitschickt.
- Schnittstelle: `POST /api/scale` mit Kopfzeile `X-Scale-Key` und z. B. `{"grams": 1234.5, "uid": "04A1B2…"}`. Antwort mit zwei Zeilen fürs Display und der Farbe der Rolle.
- **Wiegen ohne Chip:** Ab Firmware 2.8 schickt die Waage das Gewicht auch für eine Rolle ohne Chip, wenn du in der App *Mit Waage wiegen* gestartet hast. Die App bucht erst, wenn du bestätigst. An der Waage des Entwicklers läuft das so.
- Messungen erscheinen unter *Letzte Messungen* und du buchst sie mit *Übernehmen*. Mit dem Haken „Rest sofort übernehmen“ bucht die App direkt.
- **Selbst bauen:** Teileliste, Bauplan, Firmware, Lötplan und die Druckteile (3MF und STL) liegen im Projektordner `scale/`. In der App lädst du sie unter <span class="ui">Mehr › Selten gebraucht › Waage selbst bauen</span> herunter. Ungeprüft: Die Fassung mit dem geschraubten Abdeckring ist noch nicht gedruckt.

<!--{/section}-->