/* Frequent questions of the help, part 2 (setup, security and guests). Appends the questions to HELP_DATA.faq (help-data.js, loaded before).
   Use plain HTML only; the questions also appear in the FAQ chapter of the PDF guide. */
// Prefix: help – global names of this file are called help… or HELP_… (tools/global-names.mjs checks this)
HELP_DATA.faq.push(
  // group, question, answer, search words, link
    ['Erste Schritte', 'Brauche ich Proxmox?',
      `Nein. Die drei einfachsten Wege stehen im Schnellstart
        (<b>Mehr › Selten gebraucht › Handbuch &amp; PDFs</b>): <b>Windows</b> mit <code>Layerholm-Setup.exe</code> (Doppelklick, läuft als Dienst mit dem PC),
        <b>Proxmox</b> mit einem Befehl (<code>bash proxmox-install.sh</code> legt den Container selbst an) oder
        <b>Raspberry Pi</b> mit Raspberry Pi OS 64 Bit und einem Befehl (<code>sudo bash layerholm/install.sh</code>). Der Weg über den Raspberry Pi ist nicht geprüft.
        Außerdem: Debian/Ubuntu mit
        <code>install.sh</code>, NAS (Synology, QNAP, Unraid, TrueNAS) oder Raspberry Pi mit
        <b>Docker</b>, <b>Home-Assistant-Add-on</b>. Ein fertiges Speicherkarten-Abbild für den Pi gibt es nicht mehr.`,
              'proxmox raspberry pi docker podman synology qnap unraid truenas nas home assistant add-on windows ubuntu installieren setup schnellstart speicherkarte image',
                '#pdfs'],
    ['Erste Schritte', 'Wie installiere ich Layerholm auf meinem NAS?',
      `Mit <b>Docker</b>: Den Ordner <code>layerholm</code> aus dem Paket aufs NAS kopieren und die beiliegende
        <code>docker-compose.yml</code> als Projekt starten: Synology: <i>Container Manager › Projekt › Erstellen</i>; QNAP: Container Station; Unraid: Compose
        Manager; TrueNAS SCALE: Apps mit YAML. Vorher in der Datei <code>PUID</code>/<code>PGID</code> auf deinen Benutzer stellen (Synology meist 1026/100) und,
        falls 3000 belegt ist, den Port ändern. Der Ordner für die Daten heißt im Container immer <code>/data</code>
        (auf Unraid z. B. <code>/mnt/user/appdata/layerholm</code> darauf einhängen, nicht <code>/daten</code>), sonst gehen die Daten beim Neuanlegen verloren.
        Danach <code>http://&lt;IP des NAS&gt;:3000</code>. Bambu-Drucker findet die Suche im normalen Docker-Netz nicht; IP
        von Hand eintragen oder <code>network_mode: host</code> einschalten. Schritt für Schritt:
        Heft „Installation und Einrichtung“, Kapitel 5.
        Im Paket liegen außerdem <code>docker-compose.https.yml</code> (HTTPS mit Caddy) und <code>unraid-template.xml</code> für Unraid. Beide hat noch
        niemand auf einem echten Gerät ausprobiert.`,
                'nas synology qnap unraid truenas docker compose container manager podman installieren puid pgid port', '#pdfs'],
    ['Sicherheit & Daten', 'Ich nutze einen Reverse-Proxy (Nginx Proxy Manager, Traefik, NAS). Muss ich etwas einstellen?',
      `Ja, wenn der Proxy auf einem <b>anderen Gerät</b> oder im Docker-Netz läuft: Layerholm über den Proxy öffnen, <b>Einstellungen › Konto & Benutzer › Zugriff
        von außen</b> (dort steht, von welcher Adresse die Seite gerade aufgerufen wurde) und diese Adresse bei <i>Reverse-Proxy auf einem anderen Gerät
        (IP-Adressen)</i> eintragen. Ohne den Eintrag kommst du zu Hause hinein, von unterwegs weist die App dich ab. Nur Heimnetz-Adressen,
        höchstens 10, ändern nur aus dem Heimnetz. Ein Proxy auf demselben Rechner (z. B. Caddy) gilt immer.`,
              'reverse proxy nginx proxy manager traefik caddy synology nas docker x-forwarded-for vertrauenswürdig adresse zugriff von außen', '#settings?g=account&f=acc-ext'],
    ['Sicherheit & Daten', 'Die Seite ist mit meinem https-Namen manchmal nicht erreichbar. Warum?',
      `Fast immer liegt es an der Namensauflösung: Der Name zeigt mal auf Layerholm im Heimnetz, mal auf die Internet-Adresse deines Anschlusses. Über die
        kommt man zu Hause nicht hinein. Typisch, wenn AdGuard oder Pi-hole den Namen umschreibt, im Router aber noch ein zweiter DNS-Server eingetragen ist.
        <b>Abhilfe:</b> beim DynDNS-Anbieter bzw. in deiner Domain für den Namen einen A-Eintrag mit der IP von Layerholm anlegen und in der FRITZ!Box den Namen
        beim DNS-Rebind-Schutz als Ausnahme eintragen
        (Heft „Installation und Einrichtung“, Kapitel 12). Prüfen: am PC mehrmals
        <code>nslookup &lt;dein Name&gt;</code>; es muss immer die Heimnetz-IP kommen.`,
              'nicht erreichbar manchmal https dns adguard pi-hole rebind ddnss aussetzer', '#pdfs'],
    ['Erste Schritte', 'Wie bekomme ich die Adresse ohne :3000?',
      'Dafür braucht es einen Webserver davor. Auf Proxmox, Raspberry Pi, Debian oder Ubuntu: <code>WITH_PROXY=1 bash layerholm/install.sh</code> richtet <b>Caddy</b> ein ' +
        '(nur, wenn Port 80 frei ist); dann geht <code>http://layerholm.local</code>, und HTTPS mit <code>https-setup.sh</code>. Das Proxmox-Skript fragt danach ' +
          'selbst („Webserver Caddy dazu?“). Oder einen vorhandenen Reverse-Proxy nehmen und seine Adresse eintragen (siehe Frage zum Reverse-Proxy). Wo das Skript früher ' +
            'Caddy eingerichtet hat, bleibt er.', 'port 3000 ohne portnummer caddy webserver proxy mit_proxy adresse kurz', '#pdfs'],
    ['Sicherheit & Daten', 'Darf ich Layerholm weitergeben oder verkaufen?',
      `Layerholm ist Open Source unter der <b>AGPL-3.0</b>. Du darfst es kostenlos nutzen, auch im Gewerbe, ändern und weitergeben. Gibst du eine geänderte Fassung weiter
        oder lässt andere sie übers Netz nutzen, musst du ihren Quellcode offenlegen und den Hinweis auf Layerholm und unser GitHub behalten. Verkaufen ist erlaubt,
        unter denselben Bedingungen. Wer Layerholm nur für sich benutzt, muss nichts veröffentlichen. Deine Daten, Rechnungen und Druckdateien betrifft die Lizenz nicht.
        Es gibt keine Gewähr. Lizenztext und Quellcode findest du unten in den Einstellungen.`,
            'lizenz agpl quellcode mit-lizenz verkaufen weitergeben gewerbe haftung gewähr open source', '#settings'],
    ['Sicherheit & Daten', 'Sendet Layerholm Daten an die Entwickler?',
      'Nein. Layerholm läuft in deinem Netz. Eine neue Installation verbindet sich von selbst nur, um nach neuen Versionen zu suchen (zweimal am Tag, abschaltbar). ' +
      'Die Filament-Datenbank und die Bambu-Fehlertexte lädt die App erst, wenn sie gebraucht werden. Sonst geht nur raus, was du nutzt: ' +
      'Preisprüfung bei Shops, ' +
        'Benachrichtigungen und, falls eingerichtet, eine Cloud-KI (bei Bestellmails entfernt die App vorher Namen, Anschrift, E-Mail, Telefon und IBAN; was genau ' +
          'hingeht, steht unter Einstellungen › KI).', 'datenschutz daten senden telemetrie entwickler privat', '#settings?g=ki'],
    ['Sicherheit & Daten', 'Wie nehme ich meine Daten in eine neue Installation mit (z. B. nach dem Ausprobieren)?',
      `In der alten Installation <b>Einstellungen › Datensicherung &amp; Export › Umziehen › Umzugspaket herunterladen</b>: eine Datei mit Datenbank, Konten, Einstellungen,
        Bibliothek, Archiv, Warteschlange und Fotos. Papierkorb und Änderungsprotokoll ziehen nicht mit um: Hol vorher zurück, was du aus dem Papierkorb
        noch brauchst. In der neuen Installation im Willkommen-Bildschirm
        <b>Daten einspielen</b> wählen (kein Konto anlegen) und die Datei auswählen; danach mit dem bisherigen Konto anmelden. Die alte Installation danach
        abschalten, sonst buchen beide die Drucke. Das Paket enthält Zugangsdaten; bewahre es gut auf.`,
              'umzug umziehen übernehmen neue installation test ausprobieren daten mitnehmen export import paket tar wechseln docker home assistant windows raspberry',
                '#settings?g=backup&f=move-in'],
    ['Sicherheit & Daten', 'Kann die Sicherung auch auf mein NAS?',
      `Ja. <b>Einstellungen › Datensicherung &amp; Export › Kopie auf Netzlaufwerk /
        NAS</b>: einschalten, Ziel (z. B. <code>\\\\nas\\backup\\layerholm</code>), Benutzer und Passwort eintragen, wie viele Kopien bleiben sollen, dann
        <i>Verbindung testen</i>. Den Sicherungsordner von Layerholm selbst lehnt die App
        als Ziel ab. Jede nächtliche Sicherung (Datenbank und Kaufbelege) landet zusätzlich dort; schlägt es fehl, kommt eine Meldung. Fotos und Clips
        sichert die <b>Komplettsicherung</b> (ebenfalls aufs NAS); ohne sie (oder wenn sie seit über 14 Tagen scheitert) kommen sie einmal pro Woche in ein eigenes
        <b>Medienpaket</b>, das ebenfalls aufs NAS geht; dort bleiben die zwei neuesten, auf dem Rechner der App dann nur das neueste (ohne NAS-Kopie zwei). Wiederherstellen:
        erst die nächtliche Sicherung einspielen.
        Fotos und Clips holst du aus der Komplettsicherung. Gibt es keine, nimmst du das Medienpaket. Es legt nur Fotos, Clips
        und fehlende Belege zurück.`,
            'nas netzlaufwerk sicherung backup kopie extern freigabe smb medienpaket fotos clips', '#settings?g=backup&f=offsite-settings'],
    ['Erste Schritte', 'Wie spiele ich ein Update ein?',
      'Die Daten bleiben bei jedem Update erhalten, das Update ersetzt nur das Programm. Sichere zuerst, zum Beispiel unter ' +
        '<i>Einstellungen › Datensicherung &amp; Export › Umziehen</i>. <b>Proxmox, Raspberry Pi, Debian, Ubuntu:</b> Backup machen, neues Paket kopieren, ' +
        '<code>tar -xzf layerholm.tar.gz && bash layerholm/install.sh</code>. <b>Docker:</b> mit fertigem Abbild <code>docker compose pull && docker compose up -d</code> ' +
        '(meldet Docker, dass du keinen Zugriff hast, melde dich vorher bei ghcr.io an); ' +
        'selbst gebaut: Paket neben den alten Ordner, <code>tar -xzf layerholm.tar.gz && cd ' +
          'layerholm && docker compose up -d --build</code>. Der Datenordner bleibt. Hast du schon einen Ordner <code>daten</code>, ' +
          'trage in der neuen <code>docker-compose.yml</code> <code>./daten:/data</code> ein, du musst nichts umbenennen. ' +
          '<b>Home Assistant:</b> Ordner <code>layerholm</code> aus dem Add-on-Paket ' +
            'nach <code>\\\\&lt;HA-IP&gt;\\addons</code> kopieren, unter Apps (früher Add-ons) im Store ⋮ › Nach Updates suchen › Aktualisieren. <b>Windows (Setup):</b> neues ' +
              '<code>Layerholm-Setup.exe</code> ausführen; Einstellungen und Daten bleiben. <b>Windows (start-windows.cmd):</b> Fenster schließen, Ordner ersetzen, ' +
                '<code>start-windows.cmd</code>. Die neue Version steht unten in den Einstellungen. ' +
                'Ob es eine neue Version gibt, siehst du als Admin unter <i>Mehr › Status &amp; Updates</i> im Bereich <i>Updates</i>. <i>Jetzt prüfen</i> fragt sofort nach ' +
                '(nur bei eingeschalteter Suche). ' +
                'Gibt es eine neue Version, sehen Admins das Fenster <i>Update verfügbar</i>. <i>So installierst du</i> zeigt den Weg für deine Installation. ' +
                  '<b>Auf Klick (Linux, Proxmox und Windows, ab Werk aus):</b> Richte vorher den Update-Helfer ein, unter Linux mit ' +
                  '<code>WITH_UPDATE_HELPER=1</code> vor dem Installationsbefehl, unter Windows mit dem Haken „Update-Helfer einrichten“ im Setup. Unter ' +
                  'Windows ist <i>Einstellungen › Funktionen › Updates auf Klick einspielen</i> damit an, unter Linux schaltest du es ein. ' +
                  'Dann heißt der Knopf <i>Jetzt installieren</i> und spielt das Update ' +
                  'selbst ein. Geprüft in einem Proxmox-Container und in einer virtuellen Maschine mit Windows 11.',
                  'update aktualisieren neue version einspielen docker home assistant windows raspberry install.sh', '#status?t=updates&f=st-updates'],
    ['Erste Schritte', 'Wie entferne ich Layerholm wieder?',
      `<b>Windows (Setup):</b> <i>Einstellungen › Apps › Layerholm › Deinstallieren</i>: Dienst, Programm und Firewall-Regeln verschwinden, der Datenordner bleibt
        (von Hand löschen, wenn nicht mehr gebraucht).
        <b>Windows (start-windows.cmd):</b> im Ordner <code>layerholm</code> <code>uninstall-windows.cmd</code> doppelklicken: beendet die App, entfernt den
        Autostart, löscht Daten und Programm (auf Wunsch auch Node.js). <b>Linux und Raspberry Pi:</b> im Ordner mit dem entpackten Paket
        <code>sudo bash layerholm/install.sh --remove</code>. Mit <code>--keep-data</code> bleiben die Daten. <b>Docker:</b> <code>docker compose down</code>,
        dann den Ordner löschen (Daten liegen im Datenordner neben der <code>docker-compose.yml</code>). <b>Home Assistant:</b> Add-on
        deinstallieren (Daten löschen anhaken), Ordner
        <code>addons/local/layerholm</code> und <code>share/layerholm</code> löschen. <b>Proxmox:</b> Container entfernen. Daten vorher sichern: Einstellungen ›
        Datensicherung &amp; Export › Umzugspaket.`,
                'deinstallieren entfernen löschen uninstall windows docker home assistant', '#settings?g=backup&f=move-in'],
    ['Erste Schritte', 'Wie sehe ich, ob alles läuft?',
      `<b>Mehr › Status &amp; Updates</b>: alle Dienste mit grünem Haken oder rotem Kreuz (Drucker, nächtliche Sicherung, NAS-Kopie, Netzwerkfreigabe, Benachrichtigungen, Home
        Assistant, Filament-Datenbank) und der freie Platz je Laufwerk. Graue Striche heißen nur „nicht eingerichtet“. Dort auch: <i>Was ist neu?</i>`,
          'status dienste läuft alles fehler speicher laufwerk platz frei version was ist neu changelog', '#status?f=st-again'],
    ['Drucker & Drucke', 'Kann ich meine vorhandene Modellsammlung (NAS) einbinden?',
      `Ja: <b>Einstellungen › Modell-Bibliothek › Vorhandene Ordner einbinden</b>. <b>Verknüpfen</b> lässt die Dateien, wo sie sind (neue erscheinen von selbst, ein Kettenzeichen
        kennzeichnet sie); <b>Übernehmen</b> kopiert sie in die Bibliothek. Unterordner werden zu Ordnern. Unter Windows geht jeder Ordner direkt (auch \\\\nas\\…);
        im Proxmox-Container, unter Docker oder Home Assistant musst du den NAS-Ordner dort erst einhängen (siehe
        Heft „Installation und Einrichtung“, Kapitel 20).`,
            'nas sammlung ordner verknüpfen übernehmen einbinden netzlaufwerk bibliothek struktur unterordner', '#settings?g=libset'],
    ['Sicherheit & Daten', 'Kann ich Layerholm von unterwegs nutzen?',
      `Am sichersten per <b>VPN</b> (z. B. WireGuard in der FRITZ!Box): dann ist nichts offen im Internet. Unter Docker und im Home-Assistant-Add-on
        geht es nur so. Sonst geht es auch ohne VPN, aber nur, wenn du unter
        <b>Einstellungen › Konto & Benutzer › Zugriff von außen</b> einschaltest, HTTPS eingerichtet ist und das Konto die
        <b>Zwei-Faktor-Anmeldung</b> nutzt. Am Router dann nur Port 443 freigeben. Steht ein Reverse-Proxy auf einem anderen Gerät davor, dessen Adresse dort
        eintragen.
        Heft „Installation und Einrichtung“, Kapitel 11.`,
            'unterwegs internet außen extern vpn portfreigabe zwei faktor 2fa https sicherheit', '#settings?g=account&f=acc-ext'],
    ['Sicherheit & Daten', 'Wie richte ich HTTPS ein, auch ohne ddnss?',
      `Das geht auch ohne ddnss.
      Auf dem Rechner der App <code>bash layerholm/https-setup.sh</code> starten und den Anbieter wählen: ddnss, DuckDNS, deSEC, dynv6, Dynu, Cloudflare, IONOS,
        Hetzner, INWX, netcup, all-inkl, Porkbun oder jeder andere mit acme.sh-Unterstützung (über 150). Das Zertifikat kommt von Let\'s Encrypt und erneuert sich
        selbst; am Router gibst du nichts frei. Anbieter ohne Schnittstelle (z. B. Strato, No-IP): Mit eigener Domain wählst du
        „Eigene Domain OHNE DNS-Schnittstelle“ (kostenlos über DuckDNS, dynv6 oder deSEC). Sonst spielst du eigene Zertifikat-Dateien ein; die erneuern sich nicht
        selbst. Danach muss der Name zu
        Hause auf Layerholm zeigen (AdGuard/Pi-hole oder A-Eintrag beim Anbieter). Schritt für Schritt:
        Heft „Installation und Einrichtung“, Kapitel 12.`,
              'https zertifikat ssl lets encrypt ddnss duckdns cloudflare ionos hetzner strato domain dyndns dynv6 desec netcup all-inkl nfc schloss',
      '#settings?g=account&f=acc-https'],
    ['Sicherheit & Daten', 'Wie richte ich HTTPS unter Windows ein?',
      `Unter <b>Einstellungen › Konto & Benutzer › HTTPS</b> (nur Administratoren, nur aus dem Heimnetz). Du brauchst ein eigenes Zertifikat: zwei PEM-Dateien
        ohne Passwort auf dem PC, auf dem Layerholm läuft. Trag ihre Pfade ein, schalte HTTPS ein und speichere. Netzpfade nimmt Layerholm nicht.
        Andere Geräte brauchen eine Freigabe in der Windows-Firewall; den Befehl dafür zeigt die Seite. Auch das Setup kann HTTPS einschalten.`,
      'https windows zertifikat pem verschlüsselt port 8443 firewall', '#settings?g=account&f=acc-https'],
    ['Sicherheit & Daten', 'Wie richte ich die Zwei-Faktor-Anmeldung ein?',
      `<b>Einstellungen › Konto & Benutzer › Zwei-Faktor-Anmeldung › Einrichten</b>: QR-Code mit einer Authenticator-App scannen (Google/Microsoft Authenticator,
        Aegis, 1Password …), Code eintragen, die 10 Ersatzcodes aufschreiben. Handy weg: mit Ersatzcode anmelden, oder ein Admin setzt es beim Konto zurück.`,
          '2fa zwei faktor authenticator totp code ersatzcode handy verloren', '#settings?g=account&f=acc-2fa'],
    ['Drucker & Drucke', 'Wie können andere sich Drucke wünschen?',
      'Funktion <b>Druckwünsche</b> einschalten und Gäste auf der Seite <b>Gäste</b> einladen (nächste Frage). Gäste melden sich im Gast-Zugang an, ' +
        'einem eigenen kleinen Programm neben der App. Sie sehen nur ihre eigenen Wünsche, keine Kosten und kein Lager. Unter <b>Mehr › Drucken › Druckwünsche</b> nimmst du  ' +
        'Wünsche an (landen in der Warteschlange), lehnst ab oder antwortest. Mit <b>＋ Wunsch eintragen</b> trägst du selbst einen Wunsch ein, z. B. für jemanden ohne Konto. ' +
        'Mit der Funktion <b>Gast-Zugang: Wunsch für einen Gast eintragen</b> wählst du dabei einen Gast: ' +
        'Der Wunsch gehört dann dem Gast und steht im Gast-Zugang mit dem Vermerk „von der Werkstatt eingetragen“. Dort schreibt ihr euch dazu. ' +
        '<b>Annehmen</b> legt den Wunsch in die Warteschlange (mit der geslicten Datei, wenn das Modell eine hat), aber noch kein Projekt. Das holst du an der Wunschzeile mit ' +
        '<b>Projekt anlegen</b> nach; <b>Als Projekt annehmen</b> macht gleich ein Projekt mit der Person daraus. Zieht ein Gast einen schon angenommenen Wunsch zurück, ' +
        'löscht die App weder Projekt noch Warteschlangen-Eintrag und zeigt dir einen Hinweis. Beim Schreiben wählst du ' +
        '<b>Frage</b> (der Wunsch steht dann auf „Rückfrage“, bis der Gast antwortet) oder <b>Info</b> (der Stand bleibt, der Gast sieht nur die Nachricht). ' +
        'Mit der Funktion <b>Mehrere Farben je Wunsch</b> (Standard an) wählt der Gast bis zu vier Farben für einen Mehrfarbendruck, jede aus deinem Lager oder als ' +
          '<b>eigene Farbe</b> mit Farbwähler; beim Annehmen ' +
        'stehen alle Farben im Eintrag der Warteschlange bzw. in der Notiz des Projekts. Ausgeschaltet nimmt die App keine weiteren Farben mehr an.',
        'wunsch wünsche druckwünsche für gast eintragen familie verein gast druckauftrag anfrage eintragen annehmen frage info rückfrage mehrfarben mehrere farben eigene farbe ' +
          'farbwähler', '#wishes'],
    ['Drucker & Drucke', 'Wie lade ich Freunde ein, mir Druckwünsche zu schicken?',
      'Über die Seite <b>Gäste</b> (Mehr › Gäste), dort „Gast einladen“. Das geht nur mit dem Gast-Zugang: ohne ihn zeigt die Seite, wie du ihn einschaltest. ' +
        'Du trägst einen Namen ein, wählst die Gültigkeit (auch <b>dauerhaft</b>) und gibst den Link weiter; die App zeigt ihn nur dann an, und er gilt einmal. ' +
        'Der Freund legt im Gast-Zugang ein Konto mit eigenem Passwort an und wünscht sich etwas: Beschreibung ' +
        'oder Link (MakerWorld, Printables …), Foto (ohne Standortdaten), <b>Wofür?</b> (Deko, draußen, robust, hitzefest, weich; die App schlägt ein Material vor), ' +
        'Material und Farbe aus deinem Lager oder „bitte beraten“. Gäste sehen nur ihre eigenen Wünsche, keine Kosten und kein Lager. Du kannst den Wunsch annehmen, ablehnen, ' +
        '<b>Nachricht</b> (Rückfrage; ihr schreibt beide im Verlauf des Wunschs) oder <b>als Projekt annehmen</b>; den Stand sieht der Gast nach ' +
        'dem Anmelden. Im Heimnetz geht das immer; <b>von unterwegs nur</b>, wenn der Gast-Zugang hinter einem HTTPS-Proxy erreichbar ist (nächste Frage). ' +
        'Ausnahme Docker und Home-Assistant-Add-on: Dort erkennt der Gast-Zugang das Heimnetz nicht. Alle Gäste brauchen HTTPS und den Zugang von außen.',
        'einladung einladen wunsch-link freunde gast konto foto makerworld printables material farbe rückfrage sperren pforte', '#guests'],
    ['Sicherheit & Daten', 'Dürfen Gäste von unterwegs (außerhalb des Heimnetzes) zugreifen?',
      'Das hängt allein am Gast-Zugang. Im Einrichtungsassistenten oder auf der Seite <b>Gäste</b> legst du fest: <b>nur im Heimnetz</b> (der Gast-Zugang ' +
        'läuft intern, Gäste kommen nur zu Hause hinein; unter Docker und im ' +
        'Home-Assistant-Add-on geht das nicht) oder <b>auch von außen</b> (der Gast-Zugang steht hinter einem HTTPS-Proxy; Anleitung: ' +
        '<code>gateway/HTTPS-GUIDE.md</code>). ' +
        'Der Gast-Zugang lehnt Anfragen von außen ohne HTTPS selbst ab. Gäste sehen immer nur ihren eigenen Bereich (Wünsche, Fotos, Konto), kein Lager, ' +
        'keine Drucker, keine Kamera, ' +
        'keine Einstellungen; ihre Dateien bleiben in der Quarantäne, bis du sie übernimmst. Von außen gilt eine Anmeldung höchstens 12 Stunden (2 ' +
        'Stunden ohne Nutzung), im Heimnetz 7 Tage. ' +
        'Nach 5 falschen Passwörtern für denselben Namen von derselben Adresse ist diese Kombination 15 Minuten gesperrt. Die App selbst kennt keine Gast-Anmeldung mehr.',
        'gast gäste außen unterwegs internet heimnetz proxy https pforte sicherheit quarantäne', '#guests'],
    ['Sicherheit & Daten', 'Was tue ich bei einer Datenpanne beim Gast-Zugang?',
      'Auf der Seite <b>Gäste</b> im Bereich <b>Notfall: Datenpanne</b> auf <b>Gast-Zugang sperren</b> tippen und bestätigen: Alle Sitzungen enden, „Zugang von außen“ geht aus, ' +
        'offene Einladungen werden ungültig, der Gast-Zugang zeigt „Vorübergehend geschlossen“. Danach im Router die Freigabe für Port 443 schließen, ' +
          'nichts löschen und Protokoll ' +
        'und Container des Gast-Zugangs sichern. Eine Textvorlage für deine Gäste steht im selben Bereich. Bei Kunden gilt oft eine ' +
          'Meldefrist von 72 Stunden an die Aufsichtsbehörde. ' +
        'Die ganze Schrittfolge steht im Handbuch, Kapitel „Notfall: Datenpanne“ (keine Rechtsberatung). ' +
        'Meldungen dazu kommen unter der Meldungsart <b>Gast-Zugang: Sicherheit</b>.',
        'datenpanne notfall sperren pforte gast sicherheit einbruch angriff meldepflicht 72 stunden aufsichtsbehörde dsgvo vorlage gäste informieren', '#guests'],
    ['Drucker & Drucke', 'Wann laufen Gast-Konten ab? Was ist „dauerhaft“?',
      'Ein Gast-Konto gilt ab dem Einlösen der Einladung so lange, wie du beim Einladen oder Verlängern gewählt hast; der Gast-Zugang löscht es <b>30 Tage nach Ablauf</b> ' +
        '(einstellbar als Löschfrist des Gast-Zugangs). Eine Sperre wegen Nichtbenutzung gibt es nicht. ' +
        'Beim Löschen (nach der Frist oder von Hand) löscht die Werkstatt alles vom Gast: Konto, Anmeldungen, alle Wünsche (auch angenommene), ' +
        'Dateien, Fotos, Nachrichten, Termine und noch nicht gedruckte Einträge in der Warteschlange. ' +
        'Löschen Gäste ihr Konto selbst, meldet dir die App das ohne Namen (Benachrichtigungsart <b>Ein Gast hat sein Konto gelöscht</b>). ' +
        'Was du schon gedruckt hast, gehört dir und bleibt in deiner Übersicht, ohne Namen und ohne Dateien. ' +
        'An den Projekten aus seinen Wünschen leert die App „für wen“, den Namen an Unkostenbeiträgen und Notizzeilen, die nur aus dem Namen bestehen. ' +
        'In Schritten der Auftragszettel ersetzt sie den Namen. ' +
        'Steht der Name auf einer Rechnung, bleibt er dort. Was du sonst von Hand unter dem Namen angelegt hast, bleibt auch stehen. Das ' +
        'Protokoll führt Adressen nur gekürzt (90 Tage), Zeilen mit dem Namen löscht die App mit, ' +
        'Sicherungen enthalten die Daten bis zum Ende ihrer Aufbewahrungsfrist. Auf der Seite <b>Gäste</b> ' +
        'verlängerst, sperrst oder löschst du Gäste. Antwortet der Gast-Zugang gerade nicht, merkt die App eine Sperre vor und holt sie nach; bis dahin kann sich ' +
        'der Gast dort noch anmelden. Mit <b>dauerhaft</b> (auch schon bei der Einladung wählbar) läuft ein Konto ' +
        'nie ab, bleibt aber ein Gast. Unter <b>Drucken für andere</b> passt du die <b>Material-Hilfe</b> für Wünsche an und trägst einen ' +
        '<b>Kontakt für Datenschutzfragen</b> ein ' +
        '(steht im Datenschutzhinweis für Gäste; ohne Angabe heißt es dort „frag die Person, die dich eingeladen hat“).',
        'gast konto ablauf sperren löschen frist dauerhaft verlängern datenschutz material hilfe', '#settings?g=others'],
    ['Drucker & Drucke', 'Was kostet das? Wie rechne ich Kosten für Freunde aus?',
      '<b>Was kostet das?</b> gibt es im Projekt, bei einem Druckwunsch und auf der <b>Startübersicht</b>. Zeit und Gewicht liest die App aus der Slicer-Datei ' +
        '(3MF bis 100 MB, G-Code in jeder Größe) oder du trägst sie ein, die Zeit als „2:30“ ' +
        'oder „2,5“. Leistung und Verschleiß kommen vom Drucker; ist dort nichts eingetragen, nimmt die App ' +
        'Schätzwerte für das Modell. Strom und Fehldrucke lassen sich abschalten, Arbeitszeit ist optional. Das Ergebnis ist eine runde Summe („ca. 4 €“, ' +
        'Rundung wählbar). Der <b>Freundschaftspreis</b> rechnet nur das Material, auf volle Euro abgerundet (mindestens 1 €). Die Aufschlüsselung kommt nur ' +
        'auf Wunsch. <b>Teilen</b> öffnet das Teilen-Menü des Handys, sonst Text kopieren.',
        'was kostet das kosten freunde runde summe teilen rundung freundschaftspreis strom fehldrucke slicer', '#glance?f=glance-what-costs'],
    ['Drucker & Drucke', 'Was steht in „Wartet auf dich“?',
      'Die Liste zeigt, was gerade etwas von dir braucht: pausierte oder fertige Drucke, Drucke zum Erfassen und Bewerten, Rollen ohne Platz, Wartung, Druckwünsche, ' +
        'Nachbestellungen, verliehene Rollen, feuchte Lagerorte, Mahnungen und eine fehlgeschlagene Sicherungskopie. Dazu kommen fertige Sachen zum Abholen, ' +
        'fehlende Teile ohne Entscheidung, überschrittene Liefertermine und offene Defekte an Druckern, wenn du die Funktionen dafür eingeschaltet hast. ' +
        'Dringendes steht oben, danach das Älteste. ' +
        'Du findest sie unter <b>Mehr › Wartet auf dich</b> und als Kachel auf der <b>Startübersicht</b>. Tippe auf einen Satz, dann landest du genau dort. ' +
        'Ist etwas erledigt, verschwindet der Punkt. Mit <b>Später erinnern</b> (am Handy die Uhr) blendest du ihn für einen Tag aus, ' +
        'ein pausierter Druck bleibt stehen. Steht dort „Nimm das Teil von der Druckplatte“, ist der Druck fertig: ' +
        'Nimm es herunter und tippe auf <b>Erledigt</b>. Der Drucker merkt das nicht selbst. ' +
        'Jedes Konto sieht nur, was es selbst erledigen darf. Die Liste schickt keine Nachrichten. ' +
        'Ausschalten kannst du sie unter <b>Einstellungen › Funktionen › Wartet auf dich</b>.',
      'wartet auf dich liste todo aufgaben offen erledigen erledigt platte abräumen bewerten später erinnern zahl menü dringend', '#waiting'],
    ['Drucker & Drucke', 'Wie stelle ich die Startübersicht ein?',
      'Auf der <b>Startübersicht</b> siehst du Kacheln für Wartet auf dich, Drucker, Nächster Druck, Fertige Teile, ' +
        'Rollen fast leer, Nachbestellen, Wartung, Wünsche, Termine, Warteschlange, Lager, Trockenbox und Waage. ' +
        'Oben stehen die Drucker mit Balken und Restzeit, dann <b>Wartet auf dich</b> mit drei Einträgen. Was nichts zu melden hat, steht unten in <b>Alles ruhig</b>. ' +
        'Ordnest du selbst, gilt deine Ordnung und jede Kachel steht für sich. ' +
        'Eine Kachel gibt es nur, wenn ihre Funktion eingeschaltet ist und dein Konto die zugehörige Seite sehen darf. Mit <b>Kacheln anpassen</b> (unten) hakst du an, was du ' +
        'sehen willst, und schiebst die Kacheln mit den Pfeilen nach oben oder unten (geht auch mit der Tastatur). Das gilt nur für dein Konto. ' +
        '<b>Standardordnung</b> darunter setzt deine Wahl zurück. ' +
        'Nennt <b>Wartet auf dich</b> schon alle Wünsche, Wartungen oder Nachbestellungen, entfällt die eigene Kachel dazu. ' +
        'Die Seite fragt keinen Drucker zusätzlich ab. Du kannst sie unter <b>Mein Konto</b> als Startseite wählen.',
        'dashboard auf einen blick kacheln sortieren anpassen reihenfolge startseite drucker restzeit trockenbox waage termine', '#glance?f=glance-edit'],
    ['Drucker & Drucke', 'Wie setze ich einen Eintrag der Warteschlange nach oben?',
      'Jeder Eintrag hat eine <b>Priorität</b>: normal, hoch oder eilig. Eilige stehen ganz oben, dann hohe, dann normale. Mit <b>↑</b> und <b>↓</b> schiebst du einen ' +
        'Eintrag innerhalb seiner Priorität eine Stelle nach oben oder unten. Das geht auch mit der Tastatur (Tab, dann Enter). ' +
        'Priorität und Pfeile stehen am Eintrag unter <b>Drucker, Reihenfolge und mehr</b>. Wechselt ein Eintrag die Priorität, ' +
        'steht er am Ende der neuen Gruppe. Ausschalten kannst du die Funktion unter <b>Einstellungen › Funktionen › Priorität und Reihenfolge in der Warteschlange</b>.',
        'warteschlange priorität reihenfolge eilig hoch normal nach oben unten sortieren umsortieren verschieben', '#printer?t=queue'],
    ['Buchhaltung', 'Wie rechne ich Verkaufsgebühren und Verpackung ein?',
      'Schalte unter <b>Einstellungen › Funktionen</b> <i>Verkaufskanäle und Verpackung</i> ein. Dann legst du unter ' +
        '<b>Einstellungen › Rechnungen &amp; Angebote › Verkaufskanäle</b> deine Kanäle an, zum Beispiel Etsy mit 6,5 % und 0,20 €. ' +
        'In der Kalkulation des Projekts wählst du den Kanal und trägst die Verpackung ein. Die App rechnet die Gebühren in den Preis und zeigt dir, ' +
        'was nach den Gebühren bleibt. Im Angebot und in der Rechnung stehen Verpackung und Gebühren als eigene Zeilen. Die Summe bleibt gleich. ' +
        'Den Gebührensatz findest du in der Preisliste deines Kanals. Das ist keine Steuerberatung.',
        'verkaufskanal gebühren etsy ebay verpackung provision marktplatz angebot rechnung prozent', '#settings?g=invoice&f=chnl-form'],
    ['Drucker & Drucke', 'Wie viel Prozent muss ich im Slicer skalieren?',
      'Öffne <b>Mehr › Selten gebraucht › Maßstab</b>. Trage das Ist-Maß deines Modells und das Soll-Maß in Millimetern ein. Die Seite zeigt die Prozentzahl für den Slicer, ' +
        'zum Beispiel 48 mm auf 50,5 mm sind 105,21 %. Das geht für das ganze Modell und für Breite, Tiefe und Höhe einzeln. Für nur eine Achse löst du im Slicer die ' +
        'Verhältnis-Sperre. Bei einem Maßstab wie 1:87 trägst du die 87 ein und bekommst 1,15 %. Der Rechner arbeitet nur auf deinem Gerät.',
        'maßstab skalieren prozent slicer soll ist maß achse modellbau 1:87 verkleinern vergrößern skalierung', '#scaling?f=scaling-axes'],
    ['Drucker & Drucke', 'Wie warnt mich die App, wenn viele Drucker gleichzeitig heizen?',
      'Schalte unter <b>Einstellungen › Funktionen</b> <i>Heiz-Warnung</i> ein. Unter <b>Einstellungen › Strom & Steckdosen</b> legst du fest, ab wie vielen Druckern ' +
        'die App warnt. Du kannst auch eine Grenze in Watt setzen. Die Watt sind geschätzt. Du bekommst je Aufheizen eine Meldung über deine Benachrichtigungen. ' +
        'In der Ruhezeit kommt sie wie alle Meldungen später. ' +
        'Die App schaltet dabei keinen Drucker ab. Ungeprüft: Das lief bisher nur mit erfundenen Druckerdaten.',
        'heizen aufheizen gleichzeitig sicherung strom watt warnung überlast drucker steckdose', '#settings'],
    ['Drucker & Drucke', 'Wie zeige ich alle Drucker groß an der Wand?',
      'Schalte unter <b>Einstellungen › Funktionen</b> <i>Wandanzeige</i> ein und öffne <b>Mehr › Wandanzeige</b>. Du siehst jeden Drucker mit Stand, Fortschritt, Restzeit ' +
        'und der Uhrzeit, zu der der Druck fertig ist. Bei laufenden Drucken kommt einmal pro Minute ein Kamerabild dazu. ' +
        'Die Seite aktualisiert sich selbst. Mit der Taste <b>F</b> schaltest du auf Vollbild. Sie ist nur zum Lesen und nur nach der Anmeldung offen. ' +
        'Lege am besten ein Konto mit der Rolle <b>Nur ansehen</b> an. ' +
        'Ungeprüft: Das lief bisher nur mit erfundenen Daten, nicht an einem echten Drucker.',
        'wandanzeige wand bildschirm vollbild drucker restzeit kamera anzeige fernseher monitor tablet', '#wall?f=wall-full'],
    ['Lager & Rollen', 'Wie sehe ich meine Rollen neben dem Slicer?',
      'Schalte unter <b>Einstellungen › Funktionen</b> <i>Schmales Fenster neben dem Slicer</i> ein. Im <b>Lager</b> tippst du dann auf <b>Schmales Fenster öffnen</b> ' +
        'und schiebst das Fenster neben den Slicer (das Programm, das deine Druckdatei erstellt, etwa Bambu Studio). Blockiert der Browser das Fenster, ' +
        'öffnet die App die Seite im selben Tab. Oben wählst du den Drucker: Zuerst stehen die Rollen in seinen Fächern, darunter das Lager. Tippe eine Rolle an, ' +
        'dann siehst du ihre Druckwerte. Ein Tipp auf einen Wert kopiert ihn. Trägst du die Gramm aus dem Slicer ein, steht an jeder Rolle, ob sie reicht. ' +
        'Dafür muss <i>Reicht die Rolle?</i> eingeschaltet sein. Auf der Seite buchst du nichts. Die App kann das Fenster nicht vor dem ' +
        'Slicer festhalten.',
      'schmales fenster slicer bambu studio orcaslicer neben rollen rest gramm reicht kopieren druckwerte popup', '#companion'],
    ['Auswertung', 'Wie ändere ich die Diagrammart bei „Ausgaben & Verbrauch“?',
      'Unter <b>Ausgaben & Verbrauch</b> wählst du über jedem Diagramm <b>Balken</b>, <b>Linie</b> oder <b>Fläche</b>. Bei Anteilen (Kategorie, Material) gibt es ' +
        'auch <b>Torte</b>. Tippe auf einen Balken, Punkt oder ein Tortenstück, dann steht der Wert darunter. Die Werte stehen auch als <b>Tabelle</b> unter dem Diagramm. ' +
        'Die Wahl gilt je Diagramm für dein Konto und bleibt erhalten.',
        'diagramm balken linie fläche torte kuchen art wählen auswertung übersicht tabelle', '#analysis?f=period-kind'],
    ['Drucker & Drucke', 'Was hat ein Druckwunsch gekostet?',
      'Wählst du beim Erfassen oder im <b>Verlauf</b> „Für Druckwunsch“, kommt der Druck ins <b>Projekt des Wunsches</b>, auch Fehldrucke. Am aufgeklappten ' +
        'Wunsch steht dann <b>Bisher gekostet</b> mit der Zahl der Drucke, auch wenn der Gast nichts zahlt. Das siehst nur du, nicht der Gast. Ein Wunsch darf aus ' +
        'mehreren Drucken bestehen: als gedruckt gilt er mit dem Haken <b>„Wunsch ist fertig“</b>, mit „Gedruckt“ am Wunsch oder wenn alle Teile gezählt sind. ' +
        'Die App zählt die guten Teile, wenn du beim Erfassen <b>Teile auf der Platte</b> angibst.',
      'druckwunsch kosten gekostet wunsch projekt mehrere drucke fertig gedruckt fehldruck gast verlauf', '#wishes'],
    ['Drucker & Drucke', 'Wie notiere ich einen Unkostenbeitrag?',
      'Im Projekt <b>Unkostenbeitrag erhalten</b> oder unter <b>Mehr › Geld › Unkostenbeiträge</b>: Betrag, Datum, von wem, Notiz. Die Jahressumme siehst nur du ' +
        '(Admin); es gibt keine Belege, Nummern oder Steuern. Bekommst du gelegentlich nur deine Kosten erstattet, ist das in der Regel keine unternehmerische ' +
        'Tätigkeit; druckst du regelmäßig gegen Geld, wähle unter Drucken für andere „Ich verkaufe“. Keine Steuerberatung.',
        'unkostenbeitrag unkosten erstattet freunde jahressumme notiz umsatzsteuer', '#overhead?f=overhead-new'],
    ['Drucker & Drucke', 'Kann ich Rechnungen erst ausprobieren?',
      'Ja, solange es noch keine echte Rechnung gibt. Ein Admin schaltet unter <b>Einstellungen › Rechnungen & Angebote</b> den <b>Testmodus</b> ein. ' +
        'Testbelege tragen „TEST, keine gültige Rechnung“, Mails gehen nur an deine eigene Adresse. Mit <b>Richtig starten</b> löscht die App die Testdaten ' +
        'und deine erste Rechnung bekommt die erste echte Nummer. Projekte, bisherige Kunden und Einstellungen bleiben.',
        'testmodus test probe ausprobieren üben testrechnung richtig starten rechnung mahnung löschen verkaufen', '#settings?g=invoice&f=test-mode-card'],
    ['Drucker & Drucke', 'Wie zeige ich Freunden, wie weit ihr Druck ist?',
      'Mit der Funktion <b>Fortschritt am Projekt</b>: im Projekt unter <b>Für Freunde</b> offen → gedruckt → übergeben (abgeholt oder verschickt). Mit dem ' +
        '<b>Stand-Link</b> (im Projekt anlegen und weitergeben) sieht der Freund ohne Anmeldung nur Name und Fortschritt. ' +
        'Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr.',
        'fortschritt stand-link gedruckt übergeben abgeholt verschickt freunde', '#projects?f=pj-list'],
    ['Lager & Rollen', 'Wo trage ich K-Wert und Flow-Ratio ein?',
      'In der Rollenkarte über <b>Kalibrierung</b>: für die ganze Sorte oder nur diese Rolle, optional je Düse. Alle Werte: <b>Mehr › Sorten & Farben › Kalibrierung</b>.',
        'kalibrierung k wert pressure advance flow ratio flow dynamics temperatur', '#calibration'],
    ['Lager & Rollen', 'Kann ich den K-Wert vom Bambu-Drucker übernehmen?',
      'Meist nicht automatisch: Bambu-Drucker melden im LAN-Modus nur die Nummer des Flow-Dynamics-Profils, nicht den Wert, und Abfragen lehnt die Firmware ohne ' +
        'Entwicklermodus ab. Den Wert aus Bambu Studio (Kalibrierung › Flow Dynamics) im <b>Steckbrief › Kalibrierung</b> je Düse eintragen; dann steht er in der ' +
        'Fächer-Ansicht unter ' +
          'der Rolle. Meldet ein Drucker doch einen K-Wert, bietet der Dialog <b>Übernehmen</b> an.', 'bambu k wert live ams flow dynamics übernehmen steckbrief', '#calibration'],
    ['Sicherheit & Daten', 'Sind hochgeladene Dateien von Gästen sicher?',
      `Sie landen in einer <b>Quarantäne</b> und der Virenscanner prüft sie (Windows: Defender, sonst ClamAV). Nur Modelldateien (STL, OBJ, 3MF, STEP) bis
        100 MB. Gäste laden nur STL und 3MF hoch: ab Werk bis 50 MB (mit strenger Virenprüfung meist 25 MB), höchstens 3 Mal je Wunsch und Tag.
        Geslicte Dateien und G-Code nimmt die App nicht an.
        Sie prüft die Dateien nacheinander und entfernt aus 3MF Skripte und Einstellungen. Bei einem Fund löscht sie die Datei. Das Alter der
        Virensignaturen steht unter <b>Mehr › Status &amp; Updates</b>, dort gibt es auch <b>Signaturen aktualisieren</b>. Sie aktualisieren sich auch automatisch (Windows selbst,
        Linux stündlich über freshclam, Docker/Home Assistant alle 12 Stunden). Unter Linux und Proxmox startet freshclam mit dem Gast-Zugang. Ohne Gast-Zugang
        schaltest du es selbst ein: <code>sudo systemctl enable --now clamav-freshclam</code>; sind die Signaturen älter als 3 Tage, kommt eine Meldung.`,
              'virus virenscan quarantäne upload hochladen gast clamav defender sicher', '#wishes'],
    ['Drucker & Drucke', 'Fehler ohne Text. Was tun?',
      `Manche Codes (vor allem neuer Drucker) fehlen noch in Bambus Liste. Die App lädt die Liste dann neu (höchstens einmal am Tag). Fehlt der Text
        weiter: unter <b>Drucker</b> bei der Meldung <b>✎ Text vom Display eintragen</b> und abschreiben, was am Drucker-Display steht. Der Text erscheint dann in
        der App (mit „eigener Text“) und in allen Meldungen über Telegram, ntfy und Mail. Eintragen dürfen Admin und Werkstatt; leer speichern löscht den Text.`,
            'fehler ohne text meldung code hms unbekannt display eintragen eigener text pause', '#printer'],
    ['Drucker & Drucke', 'Warum zeigt die Grafik (k)eine Filamentweiche?',
      `Nur Bambu-Drucker mit zwei Düsen (z. B. H2D) können eine Weiche haben. Ohne Weiche hängt jedes AMS fest an einer Düse; die Grafik zeichnet dann zwei
        getrennte Wege. „Automatisch“ nimmt, was der Drucker meldet (H2-Serie mit Weiche: ja), sonst erkennt die App sie, sobald eine Düse aus einem AMS der anderen
        Seite lädt; fest einstellen unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten › Filamentweiche</b>.`, 'weiche filamentweiche switch zwei düsen h2d ams links rechts',
          '#settings?g=printer'],
    ['Lager & Rollen', 'Ich habe ein Schrauben-Sortiment. Wie kommen die einzelnen Größen ins Lager?',
      `Das Set unter <b>Lager › Kleinteile</b> antippen › <b>Set aufteilen …</b>: je Größe eine Zeile mit Anzahl. Jede wird ein eigenes Kleinteil mit Bestand und
        Stückpreis. Doppelte Einträge (zweimal dasselbe gekauft) führt <b>⇄ Zusammenführen</b> zusammen.`,
          'set sortiment aufteilen schraubenset zusammenführen doppelt kleinteile', '#small-parts?f=pt-add'],
    ['Lager & Rollen', 'Wo sehe ich mein Zubehör (Ersatzteile, Werkzeug) mit Bestand?',
      `Unter <b>Lager › Zubehör</b>: alles aus Ausgaben und „Ware einbuchen“ in den Kategorien Zubehör, Ersatzteile, Werkzeug und Verbrauchsmaterial, mit Suche, Kategorie,
        Lagerort und Umschalter „auch aufgebrauchte“. Antippen zeigt Kauf (Datum, Händler, Preis, Eingang) und Bestand; <b>Entnehmen / umbuchen</b> bucht
        einzelne Stück <i>in Benutzung</i> an einem Drucker oder als <i>aufgebraucht</i>, ✎ korrigiert eine Zeile. Falsch benannt? <b>✎ Bezeichnung</b> ändert den Namen,
        auch in Ausgaben und Auswertung. Packungen: <b>Stück je Packung</b> eintragen
        (beim Einbuchen zählt die Menge); der Stückpreis ist Packungspreis ÷ Stück. Mehrfach gekauft? <b>⇄ Zusammenlegen</b> addiert den Bestand und mittelt
        den Stückpreis. Die Ausgabe bleibt dabei ein einziger Eintrag; in Ausgaben und Auswertung zählt nichts doppelt. Schrauben, Magnete & Co. mit
        Mindestmenge bleiben bei den Kleinteilen. Abschaltbar unter Einstellungen › Funktionen › „Zubehör-Lager“.`,
          'zubehör lager bestand ersatzteile werkzeug verbrauchsmaterial packung stück stückpreis entnehmen benutzung drucker aufgebraucht zusammenlegen '
          + 'umbenennen bezeichnung name falsch', '#accessories?f=accessories-add'],
    ['Lager & Rollen', 'Wie behalte ich fertige Teile im Blick, die ich auf Vorrat drucke?',
      `Schalte unter <b>Einstellungen › Funktionen</b> die Funktion <b>„Fertige Teile“</b> ein und lege unter <b>Lager › Fertige Teile</b> deine Produkte an. Ordne
        Drucke beim Erfassen unter <b>Für den Vorrat</b> zu; vorhandene Stücke trägst du mit <b>Buchen › Anfangsbestand</b> ein. Du siehst je Farbe, was gedruckt,
        lagernd, reserviert und frei ist. Fällt die freie Menge unter den Mindestbestand, meldet die Seite „Nachdrucken“, ebenso die Kachel auf der Startübersicht.`,
          'fertige teile vorrat lagerdruck vorproduktion markt shop bestand auf lager mindestbestand nachdrucken produkt farbe', '#products?f=prod-add'],
    ['Lager & Rollen', 'Nimmt eine Rechnung fertige Teile aus dem Bestand?',
      `Nur wenn du Ja sagst. Nach <b>Rechnung stellen</b> fragt die App, wenn für das Projekt Stücke reserviert sind oder passende frei liegen. Du kannst die
        Zahl ändern. Nach einem Storno fragt sie, ob die Stücke zurück sollen. Im Testmodus bleibt der Bestand unverändert. Die Frage schaltest du unter
        <b>Einstellungen › Funktionen</b> aus. Preise, Rechnungen und Zahlungen ändert sie nicht.`,
          'rechnung bestand reserviert übergeben projekt kunde verkauft', '#products'],
    ['Erste Schritte', 'Ein Kunde hat mehrere Sachen bestellt. Wie behalte ich die Bestellung im Blick?',
      `Schalte unter <b>Einstellungen › Funktionen</b> die Funktion <b>„Auftragszettel“</b> ein und lege für die Bestellung ein Projekt an. Im Projekt öffnest du
        den <b>Auftragszettel</b>, hakst die Schritte ab und druckst ihn bei Bedarf auf A4 aus.`,
          'auftrag bestellung kunde mehrere teile zettel begleitschein abhaken verpacken versenden', '#projects'],
    ['Erste Schritte', 'Wo finde ich das Handbuch als PDF?',
      '<b>Mehr › Selten gebraucht › Handbuch & PDFs</b>: der Schnellstart (vier Seiten), das Handbuch, das Heft „Installation und Einrichtung“ und eine kurze Vorstellung. ' +
      'In der Hilfe steht der Schnellstart oben, die anderen Hefte stehen unten.',
        'schnellstart handbuch pdf anleitung bedienung installation einrichtung herunterladen drucken vorstellung', '#pdfs'],
    ['Erste Schritte', 'Wo finde ich die Bauanleitung, Stückliste und Druckdateien der Waage?',
      '<b>Mehr › Selten gebraucht › Waage selbst bauen</b> (oder <b>Einstellungen › Waage selbst bauen</b>). Die Seite ist immer da, auch wenn die Funktion Waage noch aus ist. '
        + 'Sie zeigt den Stand, die Stückliste und die Bauschritte und lädt die vier Druckteile (3MF und STL), den Lötplan und die Firmware herunter. '
        + TERMS_UNCHECKED_SCALE_CHIP,
        'waage selbst bauen bauanleitung stückliste druckdateien 3mf stl lötplan firmware esp32 nachbau herunterladen', '#scale-kit'],
    ['Drucker & Drucke', 'Werden Kleinteile bei den Druckkosten mitgerechnet?',
      `Ja, wenn sie einen <b>Preis je Einheit</b> haben (Lager › Kleinteile). Beim Erfassen und unter „Schnell rechnen“ bei
        <b>Kleinteile</b> eintragen; kommt der Druck aus der Warteschlange, übernimmt die App das dort hinterlegte Material automatisch. In den Druckkosten steht
        dann eine Zeile „Kleinteile“.`,
          'kosten kleinteile magnete schrauben druckkosten berechnen preis', '#calculator'],
    ['Drucker & Drucke', 'Wie viel Filament geht in Spülung und Wischturm?',
      `Schalte unter <b>Einstellungen › Funktionen</b> „Spülung und Wischturm“ ein. Beim Erfassen liest die App aus der Druckdatei, welcher Anteil in Farbwechsel
        und Wischturm ging. Diese Gramm gehören zum gebuchten Verbrauch, also ändern sich Lager, Kosten und Rechnungen nicht. Im Druck siehst du Teil und Abfall
        und kannst die Werte selbst eintragen. Unter <b>Mehr › Geld › Ausgaben & Verbrauch</b> stehen Gramm und Euro je Monat, Drucker und Material, ebenso im Monats- und
        Jahresrückblick und im CSV-Export. Dort liest <b>Alte Drucke nachrechnen</b> die Druckdateien, die noch da sind. „Nicht bekannt“ heißt: Die Datei fehlt
        oder markiert Spülung und Turm nicht. Bei Abbruch und Teilverbrauch rechnet die App anteilig und schreibt „geschätzt“ dazu. ⚠ Ungeprüft mit echten Druckern.`,
      'spülung wischturm primetower abfall farbwechsel purge flush ams verlust gramm euro', '#analysis'],
    ['Warteschlange & Druckordner', 'Wie sehe ich, welches Material für geplante Drucke fehlt?',
      `In der <b>Warteschlange</b> je Eintrag <b>Material</b>: Kleinteile je Druck eintragen (aus der Bibliothek kommt das Material des Modells automatisch mit).
        <i>Verbrauch abbuchen</i> rechnet mit allen Drucken des Eintrags, auch den abgehakten.
        Oben steht dann, was für alles Geplante fehlt (Filament und Kleinteile), mit „Fehlende Kleinteile auf den Einkaufszettel“.
        Beim Filament zählt die App alle Rollen gleichen Materials und gleicher Farbe zusammen, im AMS und im Lager, ohne verliehene Rollen und Muster.
        Reicht eine einzelne Rolle nicht für einen Druck, steht das beim Drucker darunter.`,
          'material bedarf warteschlange kleinteile fehlt bestellen magnete schrauben stückliste', '#printer?t=queue'],
    ['Lager & Rollen', 'Wo sehe ich alles zu einer Rolle?',
      `Im Lager die Rolle <b>antippen</b> (oder das Symbol <b>⋯</b> rechts). Die Rollenkarte zeigt oben Ort/Fach, Rest, Verbrauch
        und den Verlauf, darunter unter <i>Daten zur Rolle</i> Deckel, Preis je kg, Kauf, Druckwerte, Kalibrierung je Düse und wann die Rolle zuletzt
        gewogen wurde (Waage oder von Hand), dazu <i>Zuletzt gedruckt</i> und <i>Weitere Aktionen</i>.
        Hat die Rolle keinen Deckel, steht dort <b>Deckel zuordnen</b>; im Bearbeiten-Fenster (Rollenkarte › Bearbeiten) zeigt die Zeile <b>QR-Deckel</b>
        die Nummer und lässt dich scannen, eintippen oder abnehmen.`, 'rollenkarte rolle details alles infos antippen',
          '#stock'],
    ['Lager & Rollen', 'Wie lege ich eine Schublade nur für Proben an?',
      `<b>Einstellungen › Lager › Lagerorte</b>: Lagerort anlegen, bei <i>Nur für</i> nur „Proben“ anhaken, bei <i>liegt in</i> das Regal und bei <i>Max. Rollen</i>
        z. B. 20.
        Proben gehen dann dorthin (Platzvorschlag, Ware einbuchen). Die Schublade belegt im Regal keinen Platz:
        das Regal zeigt „21 von 21 belegt“ und daneben „Proben (Schublade) 3/20“.
        Nur mit der Funktion „Lagerort-Regeln und Platzvorschlag“.`, 'proben schublade fach nur proben kapazität regal belegt platz', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Wo lagere ich Zubehör und Ersatzteile, die kein Filament sind?',
      `<b>Einstellungen › Lager › Lagerorte › + Lagerort anlegen</b>, bei <i>Art</i> „Zubehör und Ersatzteile“ wählen, z. B. „Schublade Panda-Station“ mit <i>Liegt in</i>
        „Panda-Station“.
        Dort liegt nie Filament: Der Ort fehlt in jeder Rollen-Auswahl (Rolle anlegen, Ware einbuchen, Umlagern, Waage). Du wählst ihn bei Düsen und Kleinteilen als
        Lagerort, und in der Liste der Lagerorte steht, wie viele Kleinteile und Düsen dort liegen. Er belegt im Oberort keinen Platz.
        Einen Ort mit Rollen stellst du nicht um: Lager sie vorher um.`,
      'zubehör ersatzteile schublade panda lagerort kein filament düsen kleinteile art', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Was bedeuten die Regeln „Nur für“ bei einem Lagerort?',
      `Mit der Funktion „Lagerort-Regeln und Platzvorschlag“ legst du im Dialog eines Lagerorts (<b>Einstellungen › Lager › Lagerorte › ✎</b>) bei <i>Nur für</i> fest, was
        dorthin gehört. Du kannst mehreres anhaken: neue Rollen (auch Refills), angebrochene Rollen, neue Refills, Proben. Nichts angehakt heißt alle Rollen.
        Dazu kannst du bestimmte Materialien wählen. Beim Einbuchen
        und beim Zurücklegen aus der Mehrfarb-Einheit schlägt die App danach einen passenden Platz vor. Ein Platz, in den die ganze Menge nicht mehr passt, steht weiter hinten;
        ein voller Platz fällt heraus.
        <br>Fehlt dir ein Haken, leg mit <b>+ Eigene Art …</b> selbst einen an, zum Beispiel „Reste“ oder „Für Kunden“. Er steht dann bei allen Lagerorten;
        umbenennen und löschen kannst du ihn mit dem ✎ daneben. Jeder Rolle kannst du im Rollenfenster, in der Mehrfach-Auswahl oder beim Einbuchen eine <i>Eigene Art</i> geben,
        und im Lager kannst du danach filtern. Sind bei einem Ort nur eigene Arten angehakt, schlägt die App ihn nur für Rollen mit einer davon vor.
        Passt ein Ort zur Art der Rolle, steht er vorn. Von Hand legst du jede Rolle weiterhin überall hin.`,
          'lagerort regeln nur für nur neue angebrochene refills proben platzvorschlag voll eigene art reste reserve kunden', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Wie ändere ich die Reihenfolge der Lagerorte oder kopiere einen?',
      `Die Lagerorte stehen nach dem Namen (2 vor 10), bis du selbst sortierst. <b>Einstellungen › Lager › Lagerorte › Reihenfolge ändern</b>: Die Pfeile schieben
        einen Ort unter seinen Nachbarn nach oben oder unten, Unterorte gehen mit. Neue Orte stehen dann am Ende. <b>Nach Name sortieren</b> fragt nach und
        ordnet wieder alles nach dem Namen, auch die Orte, die du später anlegst. Die Reihenfolge gilt auch in den Auswahlfeldern.
        Einen neuen Ort wie einen vorhandenen legst du mit <b>+ Lagerort anlegen</b> und der <i>Vorlage</i> an: Die App übernimmt alles außer Name und QR-Etiketten.
        Auf breiten Bildschirmen geht das auch mit dem Kopier-Knopf in der Zeile.`,
          'lagerort reihenfolge sortieren verschieben oben unten kopieren vorlage duplizieren', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Brauche ich für jedes Fach im AMS einen Lagerort?',
      `Nein. Die App führt die Fächer selbst: <b>Einstellungen › Lager › Lagerorte › Fächer in deinen Druckern</b> zeigt je Einheit, wie viele belegt sind und welche Rolle
        drin liegt. Eine Rolle im AMS zählt an keinem Lagerort. Nimmst du sie heraus, geht sie an ihren alten Lagerort zurück, wenn du keinen anderen wählst.
        Nennt der Name eines Lagerorts AMS, CFS, MMU, ACE oder eine deiner Einheiten, fragt die App vor dem Speichern nach.`,
          'ams cfs fach fächer lagerort belegt leer drucker', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Was passiert mit den Rollen, wenn ich einen Lagerort lösche?',
      `Sie bleiben in der App. Liegen dort noch Rollen, fragt die App beim Löschen, wo sie wirklich liegen: Wähle einen anderen Lagerort oder, bei einer einzelnen Rolle,
        ein freies Fach im Drucker. Weißt du es noch nicht, stehen die Rollen danach ohne Lagerort im Lager; du findest sie dort mit dem Filter „ohne Lagerort“.
        Holst du den Lagerort aus dem Papierkorb zurück, liegen sie wieder dort.`,
          'lagerort löschen entfernen rollen weg verschwunden ohne lagerort ams umsortieren papierkorb', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Wie trage ich Filament mit zwei oder drei Farben ein?',
      `Tipp im Rollenfenster unter dem Farbcode auf <b>+ Weitere Farbe</b>, höchstens zweimal. Der Farbpunkt zeigt dann alle Farben, im Lager, im AMS und auf Etiketten.
        Den Farbnamen schreibst du selbst, zum Beispiel „Blau-Rot“. Zum Suchen und Rechnen nimmt die App die erste Farbe.`,
          'mehrfarbig zweifarbig dreifarbig dual tri color silk regenbogen farbe farben filament rolle', '#stock'],
    ['Lager & Rollen', 'Kann ich eine Druckplatte in mehreren Druckern benutzen?',
      `Ja. Öffne die Platte unter <b>Lager › Druckplatten</b> und hak unter <b>Passt auch in …</b> die weiteren Drucker an. Dann wählst du sie am Drucker
        wie jede andere. Liegt sie gerade woanders, steht das dabei, und beim Wählen wandert sie. Den Preis teilt die App gleichmäßig auf diese Drucker.`,
          'druckplatte platte mehrere drucker teilen buildplate bauplatte zwei drucker wandern', '#plates'],
    ['Lager & Rollen', 'Wie trage ich den Preis einer Combo ein (Drucker mit AMS)?',
      `Am einfachsten steht der ganze Preis beim Drucker. Willst du ihn aufteilen, öffne <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> › Drucker ›
        <b>Kaufbeleg eintragen</b> › <b>Combo? Preis aufteilen</b> und trag ein, was Drucker und Mehrfarb-Einheit einzeln kosten. Die App teilt
        den Preis der Combo im selben Verhältnis auf.
        Lässt du den Drucker leer, bekommt er den Rest. Laser und Düsen aus der Packung zählen zum Drucker.
        Die Summe bei „Kosten je Drucker“ bleibt gleich. Die Abnutzung je Druckstunde rechnet die App nur aus dem Preis des Druckers, sie sinkt beim Aufteilen.`,
          'combo kombi bundle preis aufteilen kaufpreis drucker ams laser düsen kaufbeleg lieferumfang', '#settings?g=printer&f=purchase-receipt'],
    ['Lager & Rollen', 'Wie lege ich viele Fächer auf einmal an und ordne ihnen Chips zu?',
      `<b>Mehr › Etiketten & QR-Deckel › QR-Deckel & Fachschilder › Fächer</b>: Halterung wählen, unter <i>Reihen von–bis</i> und <i>Fach von–bis</i> z. B. 1-01 bis 1-21 eintragen,
        bei <i>Fächer gleich anlegen in</i> das Lager oder Regal wählen und die 3MF laden. Die Fächer entstehen als Unterorte („Regal 1 Fach 1-01“)
        und sind den Etiketten schon zugeordnet.
        Danach bietet die App <b>Jetzt RFID zuordnen</b> an (Funktion „NFC“, Handy mit NFC):
        Handy der Reihe nach an den Chip jedes Fachs halten.`,
          'fächer anlegen reihe regal schildern fachschild rfid nfc chip zuordnen reihenanlage', '#labels?f=label-caps'],
    ['Lager & Rollen', 'Wie lösche ich falsch gedruckte Deckel oder Fachschilder?',
      `<b>Mehr › Etiketten & QR-Deckel (mit NFC: Etiketten, QR-Deckel & NFC) › Gedruckte verwalten</b>:
        auswählen, löschen. Vorher steht da, auf welcher Rolle ein Deckel steckt bzw. welchem Lagerort
        ein Schild zugeordnet ist; diese Zuordnung geht verloren.`, 'deckel löschen fachschild löschen fehldruck falsch gedruckt nummer', '#labels?f=label-manage'],
    ['Sicherheit & Daten', 'Gibt es ein Protokoll?',
      `Ja: <b>Mehr › Status &amp; Updates › Protokoll</b> (nur Admins): Fehler, Warnungen, Anmeldungen und wer wann was geändert hat. Filter, Suche und Download als Text; 90
        Tage. Im Telegram-Bot zeigt <b>/fehler</b> die letzten Fehler.`, 'protokoll log logbuch fehler änderungen wer hat', '#log?f=lg-q'],
    ['Erste Schritte', 'Kann ich ein eigenes Hintergrundbild nehmen?',
      `<b>Einstellungen › Darstellung › Hintergrundbild</b>: Foto wählen, dann mit „Bild abdecken“ und „Weichzeichnen“ einstellen, wie stark es durchscheint. Gilt
        für alle Geräte, je Gerät abschaltbar.`, 'hintergrund hintergrundbild foto wallpaper bild transparent', '#settings?g=display&f=wallpaper'],
    ['Lager & Rollen', 'Wie bekommt ein Farbmuster einen NFC-Chip?',
      `Unter <b>Mehr › Sorten & Farben</b> auf <b>Farbmuster drucken</b> tippen, Farben antippen und „mit NFC-Mulde“ ankreuzen. Den Aufkleber unter
        <b>Mehr › Etiketten, QR-Deckel & NFC › NFC-Aufkleber</b> als „Sorte“ mit der Nummer vom Plättchen beschreiben; er öffnet die Sortenseite, auch wenn keine Rolle mehr
        da ist.`,
          'nfc rfid chip farbmuster plättchen sorte ntag', '#labels'],
    ['Lager & Rollen', 'Kann ich auch Schrauben, Muttern und Magnete verwalten?',
      `Ja, unter <b>Lager › Kleinteile</b> mit Mindestmenge (Meldung + Einkaufszettel). Im Modell-Dialog der Bibliothek legst du eine Stückliste an und buchst den
        Verbrauch mit einem Tipp ab.`, 'kleinteile schrauben muttern einschmelzmuttern magnete kugellager stückliste', '#small-parts?f=pt-add'],
    ['Sicherheit & Daten', 'Welche Version läuft gerade?',
      `Unten in den <b>Einstellungen</b> und hier in der Hilfe steht die Version mit Datum und Kennung des Pakets. Nach einem Update sollte dort das neue Datum
        stehen; sonst die App einmal ganz schließen und neu öffnen.`, 'version update stand aktuell', '#settings'],
    ['Sicherheit & Daten', 'Kann ich von unterwegs zugreifen?',
      'Ja, am einfachsten über einen VPN-Zugang ins Heimnetz (z. B. WireGuard an der FRITZ!Box oder Tailscale). Dann gibst du am Router keinen Port frei. ' +
      'Ohne VPN braucht es HTTPS und die Zwei-Faktor-Anmeldung; unter Docker und im Add-on geht es nur per VPN. '
        + 'Siehe „Kann ich Layerholm von unterwegs nutzen?“.', 'unterwegs extern vpn', '#settings?g=account&f=acc-ext'],
    ['Sicherheit & Daten', 'Passwort vergessen?',
      `Ein Admin kann unter <b>Einstellungen › Konto &amp; Benutzer</b> ein neues Passwort setzen. Gibt es keinen Admin mehr, setzt ein Befehl auf dem Rechner der App die
        Konten zurück (siehe Heft „Installation und Einrichtung“);
        die Daten bleiben.`, 'passwort login zurücksetzen', '#settings?g=account&f=acc-pw'],
    ['Sicherheit & Daten', 'Wie gehe ich nach einem Update zur vorigen Fassung zurück?',
      `<b>Linux, Proxmox, Raspberry Pi:</b> im entpackten Paket <code>bash layerholm/install.sh --rollback</code> aufrufen.
        <b>Windows:</b> im Startmenü <b>Layerholm Vorige Fassung wiederherstellen</b> öffnen. <b>Docker:</b> Merke dir vor dem Update das alte Abbild und folge
        der <code>INSTALLATION.md</code>, Abschnitt „Zurück zur vorigen Fassung“. <b>Home-Assistant-Add-on:</b> die Sicherung wiederherstellen, die du vor dem
        Update in Home Assistant gemacht hast. Geht auch der Datenstand zurück, fehlen danach deine Änderungen seit dem Update. Unter Linux und Windows
        warnt dich das Skript vorher. Rechnungen und Zahlungen bleiben dort erhalten.`,
          'update kaputt zurück vorige alte fassung version rollback wiederherstellen downgrade', '#status'],
    ['Sicherheit & Daten', 'Nach einem Update sieht die App am Handy noch alt aus.',
      'Die App am Handy einmal ganz schließen (aus der App-Übersicht wischen) und neu öffnen. Im Browser hilft Neu laden.', 'update cache alt', ''],

    // ---- New in the big feature update ----
    ['Erste Schritte', 'Wie finde ich eine Funktion zum Ein- oder Ausschalten?',
      `<b>Einstellungen › Funktionen</b> ist in aufklappbare Bereiche gegliedert (Lager, Drucken, Einkauf, Projekte, Kunden, Rechnungen &amp; Buchhaltung,
        Auswertung …). <b>Kunden</b> stehen z. B. unter „Kunden, Rechnungen &amp; Buchhaltung“. Oben steht ein Suchfeld „Funktion suchen …“: ein
        Stichwort wie <i>kunden</i>, <i>telegram</i> oder <i>zeitraffer</i> eintippen (auch der Name eines Bereichs passt), dann bleiben nur die passenden
        Schalter übrig. Abschalten blendet die Funktion aus, die Daten
        bleiben erhalten.`, 'funktionen suchen bereiche schalter einschalten ausschalten finden', '#settings?g=features&f=feat-q'],
    ['Erste Schritte', 'Kann ich die Leiste unten anpassen?',
      `Ja: <b>Einstellungen › Darstellung › Leiste unten anpassen</b>; Konten ohne Admin-Recht (Werkstatt, Nur ansehen) finden sie unter <b>Einstellungen › Mein
        Konto</b>. Bis zu <b>5 Bereiche</b> ankreuzen und mit ↑ ↓ ordnen: neben den üblichen (Lager, AMS/CFS, Drucker,
        Einkauf, Modelle) z. B. Projekte, Tafel, Kalender, Rechnungen, Auswertung, Wartung, Inventur, Farben oder Werkstatt-Tablet.
        <b>Mehr</b> steht immer zuletzt; dort findest du alles, was nicht in der Leiste ist. Zur Wahl steht nur, was dein Konto sehen darf und dessen Funktion an
        ist. Die Wahl gilt für dein Konto auf allen Geräten (Tablet: Leiste links; PC: oben im Menü, darunter weiter alle Bereiche). Steht ein Bereich mit roter Zahl
        nicht in der Leiste, zeigt <i>Mehr</i> die Summe. <i>Standard wiederherstellen</i> holt die übliche Leiste zurück; für <b>Werkstatt</b>-Konten
        ist das die Werkstatt-Vorbelegung (Werkstatt-Tablet, Tafel,
        Kalender, Drucker, AMS/CFS; Ausgeschaltetes fällt weg, die App füllt mit Lager, Einkauf … auf). Abschalten für alle:
        <i>Einstellungen › Funktionen › Eigene Leiste unten</i>.`,
                'leiste unten reiter tabs anpassen reihenfolge eigene auswahl menü navigation', '#settings?g=display&f=tab-bar'],
    ['Erste Schritte', 'Kann ich einstellen, welche Seite beim Öffnen kommt?',
      `Ja: <b>Einstellungen › Konto &amp; Benutzer › Meine Startseite</b>, z. B. Lager, Drucker oder Warteschlange. Das gilt je Benutzer und auf allen Geräten. Links
        aus Benachrichtigungen öffnen weiterhin die passende Seite. Abschalten: <i>Einstellungen › Funktionen › Eigene Startseite</i>.`,
          'startseite start seite öffnen beginnen konto', '#settings?g=account&f=acc-start'],
    ['Erste Schritte', 'Gibt es Schnellzugriffe auf dem Startbildschirm?',
      'Ja, wenn Layerholm als App installiert ist: das App-Symbol auf dem Startbildschirm <b>lange drücken</b>, dann erscheinen <i>Lager</i>, <i>Drucker</i>, <i>Druck ' +
        'erfassen</i> und <i>Warteschlange</i>.', 'schnellzugriff verknüpfung lange drücken app symbol shortcut', ''],
    ['Erste Schritte', 'Ich komme von Spoolman, Excel oder Bambu Handy. Wie ziehe ich um?',
      `<b>Mehr › Selten gebraucht › Daten übernehmen</b>: Zuerst wählst du, woher du kommst: Spoolman, Excel-/Google-Tabelle, Bambu Handy, Zettel bzw.
        noch nichts, oder eine andere App. Danach zeigt der Assistent die passenden Schritte zum Abhaken, jeweils mit einem <i>Öffnen</i>-Knopf zur richtigen Seite.`,
          'umsteigen umzug umstieg spoolman excel google tabelle bambu handy zettel assistent', '#switchover'],
    ['Erste Schritte', 'Kann ich ein Tablet in der Werkstatt als Anzeige nutzen?',
      `Ja, mit dem <b>Werkstatt-Tablet</b> (Funktion einschalten, Standard aus), dann <b>Mehr › Werkstatt-Tablet</b>: große Ansicht mit Uhr, jedem Drucker mit
        Fortschritt, Restzeit, Endzeit, Schicht und Temperaturen, auf Wunsch mit Kamerabild (Knopf „Kamera an“), dazu die Fächer mit Farbe und Rest und die
        nächsten Drucke aus der Warteschlange. Das Kamerabild erscheint nur, solange gedruckt wird oder der Druck pausiert, und erneuert sich höchstens einmal pro Minute.
        Nach 15 Minuten schaltet sich die Kamera aus; der Knopf heißt dann wieder „Kamera an“.
        Ab sechs Druckern zeigt jede Kachel nur Stand, Fortschritt, Restzeit und Störungen, Drucker mit Störung stehen vorn. Ein Tipp öffnet die volle Ansicht.
        Die Seite aktualisiert sich alle 10 Sekunden (Warteschlange alle 30), der Bildschirm bleibt an (wenn der Browser es erlaubt), mit Knopf für
        Vollbild.`,
            'tablet wand anzeige werkstatt vollbild kiosk dashboard bildschirm an', '#tablet'],
    ['Erste Schritte', 'Windows: Warum erreicht das Handy die App nicht?',
      'Die Windows-Firewall wird nur für das <b>private Heimnetz</b> geöffnet. Steht deine Verbindung auf <b>„Öffentlich“</b>, kommt das Handy nicht durch: ' +
        'unter <i>Einstellungen › Netzwerk und Internet</i> bei deiner Verbindung das Netzwerkprofil auf <i>Privates Netzwerk</i> stellen.',
      'windows handy erreicht nicht firewall öffentlich privat netzwerkprofil verbindung'],
    ['Drucker & Drucke', 'Bambu: Warum lehnt die App den Drucker plötzlich ab („Zertifikat“)?',
      'Beim ersten Verbinden merkt sich die App das Zertifikat des Bambu-Druckers (je Adresse und Port), danach muss es stimmen. Ändern sich IP, ' +
        'Seriennummer oder Zugangscode, lernt sie es neu. Kommt bei gleicher Adresse plötzlich ein anderes Zertifikat, weist die App es ab. Dann ist ' +
        'das Gerät getauscht oder jemand im Netz dazwischen; die App sendet den Zugangscode dann nicht. Nichts am Drucker geändert? Dann <b>nicht</b> neu ' +
        'einrichten. Nur wenn er getauscht oder zurückgesetzt wurde: unter <b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> den neuen Zugangscode eintragen.',
      'bambu zertifikat abgelehnt abgewiesen getauscht verbindung tls sicherheit', '#settings?g=printer'],
    ['Erste Schritte', 'Kann ich Layerholm ohne Verbindung ansehen?',
      'Zum Lesen ja, mit der Funktion <b>Offline lesen und vormerken</b> (Standard aus): ' +
        'Zuletzt gesehene Seiten bleiben auf dem Gerät gespeichert. Ohne Verbindung steht unten „📴 ' +
        'Offline …“. Buchungen werden dann auf dem Gerät <b>vorgemerkt</b>; ist der Server wieder da, fragt die App, welche übernommen werden sollen. Das Lesen ' +
          'ohne Verbindung klappt nur über <b>HTTPS</b> (z. B. die eigene Domain über einen Reverse-Proxy), nicht über <code>http://</code> mit IP-Adresse. Ausschalten ' +
            'löscht den Speicher auf dem Gerät.', 'offline ohne internet verbindung keller funkloch gespeichert https', '#settings?g=features'],

    ['Lager & Rollen', 'Kann ich mehrere Rollen auf einmal umlagern oder als verbraucht buchen?',
      'Ja: Im Lager oben <b>Werkzeuge ▾ › Auswählen</b> tippen, Rollen anhaken und dann <i>umlagern</i>, <i>getrocknet</i>, <i>luftdicht</i>, <i>auf den Einkaufszettel</i> ' +
        'oder <i>verbraucht</i> wählen. Danach gibt es ein paar Sekunden lang <b>Rückgängig</b>; das gilt auch nach „Verbraucht“, „Angebrochen“ und „Getrocknet“ bei einer ' +
          'einzelnen Rolle. Passen Platzzahl oder Material nicht zum neuen Lagerort, steht beim Umlagern und beim Bearbeiten ein Hinweis; ' +
          'umlagern kannst du trotzdem.', 'sammelaktion mehrere auswählen umlagern verbraucht rückgängig undo', '#stock?do=select'],
    ['Lager & Rollen', 'Kann ich mehrere Standorte verwalten, z. B. Keller und Werkstatt?',
      `Ja, über <b>Lagerorte mit Unterorten</b>: Unter <i>Einstellungen › Lager › Lagerorte</i> z. B. „Keller“ und „Werkstatt“ anlegen und bei Regalen oder Boxen
        „liegt in“ den Standort wählen. Im Lager kannst du dann nach Lagerort filtern. Ziehen Rollen um, im Lager <b>Werkzeuge ▾ › Auswählen</b> und gesammelt <i>umlagern</i>.`,
          'standort mehrere orte keller werkstatt lagerort unterort liegt in umlagern', '#settings?g=stock&f=loc-list'],
    ['Lager & Rollen', 'Wie viele Meter sind noch auf der Rolle?',
      `Mit der Funktion <b>Restlänge in Metern</b> steht neben dem Gewicht ungefähr die Länge, gerechnet aus der Dichte und 1,75 mm Durchmesser. Die Dichte kommt
        aus dem Steckbrief der Sorte, sonst nimmt die App einen Standardwert je Material.`, 'meter länge restlänge dichte', '#stock'],
    ['Lager & Rollen', 'Wie lernt die App das Gewicht der leeren Spule?',
      `Mit der Funktion <b>Leerspulen-Gewicht lernen</b>: Beim „Verbraucht“ fragt die App nach dem Gewicht der leeren Spule. Einmal auf die Waage legen und eintragen.
        Die App merkt sich das Gewicht je Hersteller und Rollengröße und verwendet es bei neuen Rollen.`, 'leerspule gewicht lernen wiegen leer verbraucht', '#stock'],
    ['Lager & Rollen', 'Kommt die leere Spule automatisch zu den Leerspulen?',
      `Nach <b>Verbraucht</b> bei einer einzelnen Rolle fragt der Dialog: <b>Leere Spule zu den Leerspulen buchen?</b> Die passende Sorte (gleicher Hersteller und
        Größe) ist vorausgewählt, sonst „neu: Hersteller · Leerspule“. <i>Ja, buchen</i> zählt eine dazu, <i>Nein, weggeworfen</i> nicht; doppelt buchen geht nicht.
        Bei Refills ohne eigene Spule kommt die Frage nicht. Verbrauchst du mehrere Rollen per Sammelaktion, zählt die passende Sorte wie bisher automatisch (nur
        Sorten mit „Beim Aufbrauchen automatisch +1“).`, 'leerspule leere spule verbraucht buchen weggeworfen refill', '#empty-spools'],
    ['Lager & Rollen', 'Ich habe leere Spulen verkauft oder weggeworfen. Wie trage ich das ein?',
      `<b>Lager › Leerspulen</b> › <b>Verkauft</b> oder <b>Entsorgt</b>: Anzahl je Sorte eintragen, bei Verkauft zusätzlich den Erlös gesamt (€) und auf Wunsch
        eine Notiz (z. B. Kleinanzeigen). Die App verteilt den Erlös nach Stückzahl auf die Sorten und zeigt ihn im Verlauf; oben steht „Bisher … verkauft für … € · …
        entsorgt“. Mehr als vorhanden lässt sich nicht austragen.`, 'leerspulen verkauft entsorgt erlös kleinanzeigen weggeworfen', '#empty-spools'],
    ['Lager & Rollen', 'Übernimmt die Filament-Datenbank auch Temperaturen?',
      'Ja. Beim Anlegen über „Aus Filament-Datenbank übernehmen“ erscheint, wenn die Datenbank Werte kennt, der Haken <i>Auch für den Steckbrief übernehmen</i> mit ' +
        'Temperaturen und Dichte. Die App trägt nur in leere Felder des Steckbriefs ein.', 'filament datenbank spoolmandb temperatur dichte steckbrief übernehmen', '#stock'],
    ['Lager & Rollen', 'Kann ich eine neue Rolle per Foto vom Etikett anlegen?',
      `Ja, mit der Funktion <b>Etikett-Foto (KI)</b> (Standard aus): Neue Rolle › <b>Etikett fotografieren, KI füllt aus</b>. Die KI liest Hersteller, Material,
        Farbe, Gewicht und Charge. Dafür muss unter <i>Einstellungen › KI</i> eine KI eingerichtet sein: <b>Ollama</b> mit einem Bildmodell (im Feld „Bildmodell“, z.
        B. <code>qwen2.5vl:3b</code> oder <code>gemma3:4b</code>) oder <b>Claude/OpenAI</b> per API-Schlüssel. Bei API-Anbietern geht das Foto an den Anbieter.
        Das Ergebnis vor dem Speichern prüfen.`, 'foto etikett kamera ki bild ollama bildmodell qwen gemma anlegen', '#stock'],
    ['Lager & Rollen', 'Welche fast leeren Rollen kann ich noch verdrucken?',
      '<b>Mehr › Lager-Werkzeuge › Reste</b> zeigt fast leere Rollen und was du früher mit so wenig Filament schon gedruckt hast.', 'reste resteverwertung fast leer verbrauchen',
        '#stock-tools?t=leftovers&f=lp-box'],
    ['Lager & Rollen', 'Wie finde ich eine Rolle in einer bestimmten Farbe?',
      '<b>Mehr › Lager-Werkzeuge › Farbe suchen</b>: Farbe wählen oder einen Farbcode einfügen; die App zeigt die ähnlichsten Rollen im Lager.',
        'farbe suchen ähnlich farbcode hex rolle finden', '#stock-tools?t=color&f=lp-box'],
    ['Lager & Rollen', 'Kann ich zwei Sorten vergleichen?',
      'Ja: <b>Mehr › Lager-Werkzeuge › Vergleichen</b> stellt zwei Sorten nebeneinander: Preis je kg, Verbrauch, Fehldrucke und Druckwerte.',
        'vergleichen sorte gegenüberstellen preis', '#stock-tools?t=compare&f=lp-box'],
    ['Lager & Rollen', 'Wie räume ich doppelte Farbnamen und alte Einträge auf?',
      '<b>Mehr › Lager-Werkzeuge › Aufräumen</b>: doppelte Farb-Schreibweisen zusammenführen, alte Steckbriefe und leere Lagerorte löschen.',
        'aufräumen doppelt farbname steckbrief lagerort löschen', '#stock-tools?t=tidy&f=lp-box'],
    ['Lager & Rollen', 'Wie haben sich meine Filamentpreise entwickelt?',
      '<b>Mehr › Lager-Werkzeuge › Preise</b>: die bezahlten Preise je kg einer Sorte über die Zeit, dazu die Preisprüfung.',
        'preis preisentwicklung verlauf kg teurer günstiger', '#stock-tools?t=prices&f=lp-box'],
    ['Lager & Rollen', 'Ich habe eine Rolle verliehen. Wie merke ich mir das?',
      'Mit der Funktion <b>Rollen verleihen</b>: auf der Rollenkarte eintragen, an wen und bis wann. Alle verliehenen Rollen stehen unter <b>Mehr › Lager-Werkzeuge › ' +
        'Verliehen</b>. Ist das Rückgabedatum vorbei, erinnert die App einmal am Tag um 10 Uhr. Bei der Inventur stehen sie getrennt und zählen nicht als fehlend. ' +
        'Legst du eine verliehene Rolle in ein Fach, fragt die App zuerst, ob sie zurück ist. Verleihst du eine Rolle, die laut App in einem Fach steckt, fragt sie, ob ' +
        'du sie herausgenommen hast. Liest der Drucker ihren Chip in einem Fach, gilt sie als zurück. Meldet er sie ohne Unterbrechung weiter im selben Fach, bleibt der ' +
        'Eintrag bestehen und die App sagt es dir. Auch der Chip auf der Waage beendet das Verleihen.',
      'verleihen verliehen ausleihen rückgabe erinnerung', '#stock-tools?t=lent&f=lp-box'],
    ['Lager & Rollen', 'Wo trage ich die Charge oder Lot-Nummer ein?',
      `Mit der Funktion <b>Charge / Lot je Rolle</b> auf der Rollenkarte: Chargennummer vom Etikett eintragen; so findest du später Rollen derselben Charge (z. B.
        für gleiche Farbe bei großen Teilen).`, 'charge lot chargennummer batch etikett', '#stock'],
    ['Lager & Rollen', 'Welches Material nehme ich wofür?',
      `Der <b>Material-Ratgeber</b> unter <b>Mehr › Lager-Werkzeuge › Material</b> erklärt PLA, PETG, ABS, ASA, TPU, PA, PC und mehr: wofür, wie heiß, trocknen,
        für draußen geeignet.`, 'material ratgeber pla petg abs asa tpu pa pc wofür', '#stock-tools?t=guide&f=lp-box'],

    ['AMS/CFS', 'Geht die Fächer-Ansicht auch mit MMU, Toolchanger oder Creality CFS?',
      `Ja, mit der Funktion <b>Mehrere Fächer bei Klipper &amp; Creality</b> (Standard aus): Happy Hare MMU, Toolchanger (mehrere Extruder) und Creality CFS
        erscheinen wie eine Mehrfarb-Einheit (Name CFS, MMU oder Toolchanger), je 4 Fächer eine Einheit.
        Rollen den Fächern zuordnen, die App bucht je Fach. Bei Toolchangern kennt Klipper das Material nicht,
        darum ordnest du die Rollen in der App zu. Wie du einen Creality K2 mit CFS einrichtest, steht in der nächsten Frage unter „Drucker &amp; Drucke“.`,
          'mmu happy hare toolchanger cfs creality klipper mehrere fächer extruder', '#ams'],
    ['AMS/CFS', 'Ich kann keine Rolle ins Fach legen: Die Liste ist leer. Was tun?',
      `Eine Rolle kommt immer <b>erst ins Lager, dann ins Fach</b>. Das gilt für jede Mehrfarb-Einheit, auch für das Creality CFS: Die App legt nur Rollen ein, die sie schon kennt.
        Ist keine freie Rolle im Lager, zeigt „Rolle für …“ den Hinweis „Die Rolle muss erst ins Lager“. Tippe auf <b>Rolle einbuchen</b>; das öffnet das Lager. Dort
        legst du die Rolle an (oder über <i>Einkauf › Einbuchen</i> mit Preis und Lagerort), danach wählst du sie im Fach aus. Rollen, die schon in einem anderen
        Fach stecken, stehen weiter hinten in der Liste.`,
          'rolle ins lager einbuchen erst lager dann fach liste leer keine rolle einlegen cfs ams fach zuordnen', '#ams'],
    ['AMS/CFS', 'Ich wechsle eine Rolle in der App, und nach ein paar Sekunden steht wieder die alte da. Warum?',
      `Der Drucker meldet im Fach noch den Chip der alten Rolle. Mit der Funktion <b>Mehrfarb-Einheit: Wechsel von Hand bleibt</b> (Standard an)
        bleibt dein Wechsel trotzdem stehen. Erst wenn der Drucker einen anderen oder keinen Chip meldet, gilt wieder der Chip. Die Live-Ansicht zeichnet Änderungen innerhalb
        weniger Sekunden neu, auch wenn sie von einem anderen Gerät kommen. Ist die Funktion unter <i>Einstellungen › Funktionen</i> aus, gilt wieder, was der Drucker meldet.`,
          'wechseln rolle springt zurück alte rolle chip abgleich live ansicht neu laden', '#ams'],
    ['AMS/CFS', 'Die App fragt „Rolle aus der Mehrfarb-Einheit genommen?“ Was soll ich antworten?',
      `Der Drucker meldet das Fach seit einer Minute leer, aber in der App liegt dort noch eine Rolle. Du siehst Hersteller, Material, Farbe, Rest und Fach.
        <b>Nein, sie steckt noch drin</b>: die App lässt alles, wie es ist. <b>Ja, herausgenommen</b>: danach wählst du, wohin die Rolle kommt: ein Lagerort,
        der Trockner (ein Lagerort wie jeder andere) oder „verbraucht“.
        <b>Später</b> schließt das Fenster; die App fragt erst wieder, wenn du sie neu lädst. Bambu-Rollen mit Chip löst das nicht aus.
        Kurze Aussetzer beim Wechseln zählen nicht. Abschalten: <i>Einstellungen › Funktionen › Mehrfarb-Einheit: Belegung vom Drucker übernehmen</i>.`,
          'rolle aus dem ams genommen herausgenommen fach leer rückfrage trockner lager verbraucht übernehmen', '#ams'],
    ['AMS/CFS', 'Was bedeutet „Rolle in der Mehrfarb-Einheit erkannt“?',
      `Im Fach steckt laut Drucker eine Rolle ohne Chip, und die App führt das Fach als leer. Die App zeigt Typ und Farbe und schlägt bis zu acht ähnliche Rollen aus dem
        Lager vor. Tippst du eine an, kommt sie ins Fach. <b>Nicht übernehmen</b> ändert nichts; für dieselbe Rolle fragt die App dann nicht erneut, bis der Drucker
        etwas anderes meldet. Passt keine, tippe auf <b>Andere Rolle anlegen</b>
        (ohne Vorschläge heißt der Knopf <b>Rolle anlegen</b>). Material, Farbe und Rest vom Drucker stehen dann schon im Formular, und nach dem Speichern liegt
        die Rolle im Fach.`,
          'rolle im ams erkannt fremdrolle ohne chip vorschlag fach leer zuordnen', '#ams'],
    ['AMS/CFS', 'Welche Rollen trägt die App nach dem Trocknen als „getrocknet“ ein?',
      `Nur die, die fast die ganze Trocknung im Fach lagen, mindestens 90 % der Zeit. Eine Rolle, die du mittendrin eingelegt oder zwischendurch herausgenommen und wieder
        eingelegt hast, trägt die App nicht ein. In der Meldung steht dann der Grund. Trocknungen unter 20 Minuten zählen gar nicht. Den Strom teilt die App auf die eingetragenen
        Rollen auf; trägt sie keine ein, schreibt sie auch kein Trocknungsprotokoll. Die Zeit, ab der eine Rolle im Fach liegt, merkt sich die App nur im Speicher; nach einem
        Neustart der App ist sie weg.`,
          'trocknen getrocknet ams ht nachzügler eingelegt trocknungsprotokoll 90 prozent', '#ams'],

    ['Drucker & Drucke', 'Wie binde ich einen Creality K2, K2 Plus oder K2 Pro mit CFS ein?',
      `Die App liest den K2 über <b>Klipper (Moonraker)</b> mit. Voraussetzung: Moonraker des Druckers ist im Heimnetz erreichbar, du kommst also mit dem Browser auf seine
        Weboberfläche (Mainsail oder Fluidd).
        <ol><li><b>Einstellungen › Drucker & Mehrfarb-Einheiten</b> › Drucker anlegen. <b>Im Netz suchen</b> findet den K2 und trägt Adresse und Modell ein, wenn
        sein Name „K2“, „K2 Plus“
          oder „K2 Pro“ enthält. Sonst trägst du die Adresse selbst ein, z. B. <code>192.168.1.60</code>; ohne Port gilt 7125.</li>
        <li>Typ / Schnittstelle: <b>Klipper (Moonraker)</b>. Modell: <b>Creality K2 (mit CFS)</b>, <b>Creality K2 Plus (mit CFS)</b> oder <b>Creality K2 Pro
        (mit CFS)</b>. Einen eigenen Typ „K2“ gibt es nicht: Der Typ bleibt „Klipper (Moonraker)“, und der Hinweis darunter nennt K2, K2 Plus und K2 Pro.
          Mit dem Modell stimmen Zeichnung und Wartungslinks (Creality-Wiki). Verlangt Moonraker einen API-Key, trägst du ihn ein.</li>
        <li>Für das CFS schaltest du unter <b>Einstellungen › Funktionen</b> <b>Mehrere Fächer bei Klipper &amp; Creality</b> ein (Standard aus). Dann erscheint das CFS im
          Reiter <b>AMS/CFS</b> wie eine Mehrfarb-Einheit („CFS 1“), je vier Fächer eine Einheit, mit Material und Farbe aus dem CFS.</li>
        <li>Rollen ins CFS legst du so: Die Rolle muss erst im Lager stehen, dann ordnest du sie dem Fach zu („Ich kann keine Rolle ins Fach legen“).</li></ol>
        <b>Das geht:</b> Druck, Fortschritt, Schicht, Restzeit, Düsendurchmesser, Temperaturen; die CFS-Fächer mit Material und Farbe; welches Fach gerade druckt
        (melden mehrere CFS zugleich ein Fach, bleibt das offen). Menge und Farben des Drucks liest die
        App aus den Angaben, die der Drucker selbst meldet, auch wenn die Datei sich nicht abfragen lässt.
        <b>Das geht noch nicht:</b> Restmengen im CFS zeigt die App nicht. Creality-Chips sind verschlüsselt, ein
        Chip-Abgleich wie bei Bambu entfällt; die Rollen ordnest du von Hand zu. Die Abbuchung je Farbe läuft ab Werk (Funktion „Creality: Verbrauch je Farbe
        abbuchen“): Ohne Druckdatei und mit „Automatisch buchen“ zieht die App beim Druckstart den Verbrauch je Farbe von der Rolle im
        passenden CFS-Fach ab. <b>Farbe n im Slicer muss dem CFS-Fach n entsprechen</b>, sonst bucht sie von der falschen Rolle. Ist ein Fach leer oder passt
        die Rolle nicht, bleibt der Druck unter „Druck erfassen“.
        Die App steuert den Drucker nicht.
        <b>Stand:</b> Teilweise an einem echten K2 geprüft (Fächer, Farben, aktives Fach). Mehrere CFS und Original-Spulen mit Chip sind ungeprüft. Zeigt das CFS keine
        Fächer, nimm unter
        <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i> <b>Diagnose aufzeichnen</b> (nur Admins) und schicke die Datei über <i>Hilfe › Fehler melden</i>: Die
        Aufzeichnung enthält
        auch die Liste der Drucker-Objekte, damit die richtigen Namen vorliegen.`,
          'creality k2 k2plus k2pro plus pro cfs moonraker klipper einrichten verbinden einbinden mehrere fächer farbsystem diagnose', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann ich einen Creality K1 oder K2 ohne Root einbinden?',
      `Ja: Funktion <b>Creality K1/K2 ohne Root</b> einschalten, dann unter <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i> den Typ „Creality K1 / K2 ohne
        Root“ wählen; nur die IP-Adresse ist nötig. Die App liest den Stand mit, den die Original-Firmware im Heimnetz auf Port 9999 sendet (so wie
        Creality Print), und steuert nichts. Die Druckdatei kann die App auf diesem Weg nicht holen; Kamera nur bei der K1-Serie. Ist dein Drucker gerootet und läuft
        Klipper, nimm lieber „Klipper (Moonraker)“; für den K2 mit CFS steht die Anleitung in der Frage davor.
        ${TERMS_UNCHECKED} Schick Rückmeldungen über <i>Hilfe › Fehler melden</i>.`,
              'creality k1 k2 ohne root original firmware port 9999 creality print testphase', '#settings?g=printer'],
    ['Drucker & Drucke', 'Kann Layerholm eine Datei an meinen Bambu-Drucker schicken und starten?',
      `Ja, mit der Funktion <b>Datei an Bambu senden und starten</b>: nur zusammen mit der <b>Live-Steuerung</b> und <b>auf eigene Gefahr</b>. Bambu dokumentiert das Starten
        über das Heimnetz nicht offiziell. In der Warteschlange <b>An … senden</b>: Die App lädt die geslicte .gcode.3mf per FTPS (Dateiübertragung) auf die SD-Karte und startet
        sie. Die App ordnet die Fächer nach Material und Farbe zu und nimmt bei gleicher Farbe eine Rolle, deren Rest reicht;
        fehlt ein Filament, startet sie nicht. Wählbar: Bett vorher vermessen, Zeitraffer am
        Drucker. Du bestätigst „Druckbett frei“ und „auf eigene Gefahr“. ${TERMS_UNCHECKED} Drucker mit zwei Düsen: nur hochladen, am Drucker starten. Bleib in der Nähe,
        bis die erste
        Schicht liegt.`,
              'bambu senden starten ftps sd karte drucken warteschlange eigene gefahr', '#printer?t=queue'],
    ['Drucker & Drucke', 'Wie bekomme ich einen Zeitraffer vom Druck?',
      `Funktion <b>Zeitraffer</b> einschalten (Standard aus). Die App sammelt während des Drucks Kamerabilder und macht daraus ein kurzes Video, zu sehen beim Druck
        und in Telegram über den Knopf „🎞 Zeitraffer zeigen“ unter der Fertig-Meldung (die App verschickt es nicht von selbst). Unter
        <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i> stellst du ein, wie oft ein Bild entsteht und wie lange die Videos aufgehoben werden. Voraussetzung:
        <b>ffmpeg</b> auf dem Rechner der App (<code>apt install -y ffmpeg</code>) und etwas Speicherplatz. Das Video gehört zu dem Druck, der während der
        Aufnahme lief. Ohne passenden Druck oder bei weniger als 10 Bildern entsteht keins. Scheitert die Umwandlung, behält die App die Bilder im Datenordner unter
        <code>timelapse</code> und nennt beim Zeitraffer in den Einstellungen den Grund.`, 'zeitraffer timelapse video ffmpeg kamera',
          '#settings?g=printer&f=tl-form'],
    ['Drucker & Drucke', 'Wo sehe ich eine Übersicht über alle meine Drucke?',
      `<b>Mehr › Auswertung › Druckstatistik</b>: <i>Zeitraum</i> (oben wählbar: aktueller oder letzter Monat, letzte 6 oder 12 Monate, ein Jahr, ein Monat oder alles;
        Stunden, Filament, Kosten je Monat bzw. Tag, offene Projekte, Warteschlange),
        <i>Galerie</i> der fertigen Drucke (filterbar nach Projekt und Material), <i>Modelle</i> mit Verlauf und Druckprofil je Modell und
        <i>Drucker &amp; Fehldrucke</i>. Im Druck-Verlauf steht außerdem das Foto vom Druckende.`, 'übersicht galerie fotos druckwerkzeuge statistik monate', '#print-tools'],
    ['Drucker & Drucke', 'Wie habe ich ein Modell beim letzten Mal gedruckt?',
      `<b>Mehr › Auswertung › Druckstatistik › Modelle</b>: je Modell, wie oft es gedruckt wurde, wie oft es gelungen ist, Gramm, Kosten und mit welcher Rolle. Im
        <b>Druckprofil</b> merkst du dir Rolle, Platte, Temperaturen und Notizen, die bei diesem Modell funktionieren.`,
          'nochmal drucken modell verlauf druckprofil einstellungen merken', '#print-tools'],
    ['Drucker & Drucke', 'Welcher Drucker ist am günstigsten, welche Sorte macht Ärger?',
      `<b>Mehr › Auswertung › Druckstatistik › Drucker &amp; Fehldrucke</b>: Kosten je Stunde und kg, Fehldrucke, Auslastung, Druckzeit gegenüber dem Slicer und
        verbrauchte Lebensdauer je Drucker und welche Sorten am häufigsten Fehldrucke haben.`, 'drucker vergleich fehldruck sorte statistik auslastung slicer zeit',
          '#print-tools'],
    ['Drucker & Drucke', 'Kann ich ein AMS-Fach vom Handy aus einstellen?',
      `Bei Bambu-Druckern mit der Funktion <b>AMS-Fach vom Handy einstellen</b> (Standard aus): Steckt in einem Fach ohne Bambu-Chip laut App eine andere
        Rolle, als der Drucker meint, zeigt die Ansicht „AMS / CFS“ <b>Fach am Drucker einstellen</b>. Layerholm schickt dann Material (allgemeines Profil, z. B. „Generic
        PETG“), Farbe und Temperaturbereich ans Fach, wie „Filament bearbeiten“ am Display. Nicht während eines Drucks und nicht bei Rollen mit Bambu-Chip. Bambu
        beschreibt das nicht offiziell; prüf danach am Drucker. ${TERMS_UNCHECKED}`, 'ams fach einstellen material farbe drucker schicken', '#ams'],
    ['Drucker & Drucke', 'Warnt die App, wenn das falsche Material im Drucker steckt?',
      `Ja (Funktion <b>Materialprüfung beim Start</b>, Standard an). Startet ein Druck, holt die App die Datei und vergleicht: Braucht die Datei ein Material, das in
        keinem Fach des Druckers steckt (z. B. PETG, aber nur PLA geladen), kommt sofort eine Warnung (Benachrichtigungsart „Beim Druckstart“). Die Farbe prüft sie
        dabei nicht, nur die Materialart. Drucker, die keine Fächer melden, prüft die App nicht.`, 'material falsch petg pla warnung start prüfung', '#printer'],
    ['Drucker & Drucke', 'Woher kam das Filament für ein bestimmtes Teil?',
      `Im Druck auf <b>Rückverfolgung</b> tippen: Drucker, Rollen mit <b>Charge</b>, Kaufdatum, Laden und Trocknung, Düse, Druckplatte, Start und Ende laut
        Drucker, die letzten Wartungen vor dem Druck, Projekt, Kunde und Person, alles auf einer Seite, auch als Text zum Kopieren. Die Charge trägst du in der
        Rolle ein (Funktion „Charge“).`, 'rückverfolgung charge lot herkunft reklamation teil qualität', '#printer'],
    ['Drucker & Drucke', 'Kann ich ein fertiges Teil beschriften?',
      `Ja. Im Druck findest du <b>Etikett fürs Teil</b>: einen QR-Aufkleber (Papier wählbar) mit Name, Material, Farbe, Datum und Druckwerten. Wer den Code
        scannt, landet direkt bei diesem Druck.`, 'etikett teil aufkleber qr fertig beschriften', '#printer'],
    ['Drucker & Drucke', 'Wo finde ich eine Anleitung für eine Wartungsaufgabe?',
      `Mit der Funktion <b>Anleitungen zur Wartung</b> hat jede Aufgabe einen Link (Hersteller-Wiki, Video). Ist keiner hinterlegt, öffnet der Link eine Suche in der
        Hilfe des Herstellers (Bambu-Wiki, Prusa, Creality, Voron).`, 'wartung anleitung wiki video link hilfe', '#maintenance'],
    ['Drucker & Drucke', 'Kann die Wartung Ersatzteile abbuchen?',
      `Ja, mit der Funktion <b>Ersatzteile zur Wartung</b>: Der Aufgabe ein Ersatzteil aus <i>Lager › Kleinteile</i> zuordnen. Die Aufgabe zeigt den Bestand, beim
        Erledigen bucht die App es ab; fehlt das Teil, kommt es auf den Einkaufszettel.`, 'ersatzteil wartung kleinteile abbuchen einkaufszettel', '#maintenance'],
    ['Drucker & Drucke', 'Was bedeutet eine Fehlermeldung meines Bambu-Druckers?',
      `Mit der Funktion <b>Hilfe zu Druckerfehlern</b> steht bei einer Bambu-Fehlermeldung (HMS) ein Link zu den Lösungsschritten im Bambu-Wiki, in der App und in
        der Benachrichtigung.`, 'fehler hms fehlermeldung bambu wiki lösung', '#printer'],
    ['Drucker & Drucke', 'Kann die App meinen Filamenttrockner schalten?',
      `Ja, mit der Funktion <b>Filamenttrockner über Steckdose</b> (Standard aus): Die Dose unter <i>Einstellungen › Strom &amp; Steckdosen</i> als „Filamenttrockner“ zuordnen.
        Legst du Rollen „in den Trockner“, schaltet die App die Steckdose an und nach der eingestellten Zeit wieder aus; das Trocknungsprotokoll bekommt den Strom dazu.
        ${TERMS_UNCHECKED_OWN_DRYER}`,
          'trockner filamenttrockner steckdose trocknen schalten', '#settings?g=power'],
    ['Drucker & Drucke', 'Gibt es einen Notfall-Knopf?',
      `Ja, die Funktion <b>Notfall-Knopf „Alle Drucker aus“</b> (Standard aus, <b>auf eigene Gefahr</b>) setzt auf der Drucker-Seite einen Knopf, der alle Drucker-
        und Trockner-Steckdosen sofort ausschaltet, auch wenn ein Drucker heiß ist oder gerade druckt.
        Bleibt ein Drucker an, weil seine Steckdose nicht antwortet oder er keine hat, nennt ihn die App. Schalte ihn dann von Hand aus.
        Ein Drucker, der mitten im Druck den Strom verliert, kann ein Fehldruck werden. Du schaltest den Knopf unter
        <i>Einstellungen › Strom &amp; Steckdosen</i> ein. Nutze den Knopf nur im Notfall. ${TERMS_UNCHECKED}`,
          'notaus notfall alle drucker aus steckdose', '#printer?t=live&f=b-emergency-stop'],
    ['Drucker & Drucke', 'Wo schalte ich meinen Drucker aus oder ein?',
      `Mit der Funktion <b>Drucker aus- und einschalten</b> (Standard aus, <b>auf eigene Gefahr</b>). Schalte sie unter <i>Einstellungen › Strom &amp; Steckdosen</i> ein
        (auch unter <i>Funktionen</i>) und ordne dort dem Drucker seine Steckdose zu. Danach steht der Knopf auf der Drucker-Seite unter der Karte des Druckers. Nur Admins
        sehen ihn. Ausschalten lehnt die App ab, solange der Drucker druckt, eine Mehrfarb-Einheit trocknet oder ein Heizer heiß ist. Warte, bis die Lüfter
        stehen. ${TERMS_UNCHECKED_POWER_BUTTON}`,
          'drucker ausschalten einschalten steckdose strom knopf', '#printer?t=live&f=ppow-box'],
    ['Drucker & Drucke', 'Kann Layerholm auf einen Rauchmelder reagieren?',
      `Mit der Funktion <b>Rauch-/Temperaturmelder</b> (Standard aus): Schlägt ein Melder in Home Assistant an, schaltet die App alle Drucker- und Trockner-Steckdosen aus und
        meldet sich sofort. Eine Steckdose, die nicht antwortet, versucht die App weiter abzuschalten. Jede schaltet sie dabei nur einmal ab:
        Schaltest du sie wieder ein, bleibt sie an. Solange der Alarm läuft, fragt die App vor jedem Einschalten, Heizen, Fortsetzen und Druckstart
        „Trotzdem einschalten?“. Telegram-Bot und API-Schlüssel bekommen ein Nein. Der Notfall-Knopf geht weiter ohne Rückfrage.
        Fällt der alarmierende Melder aus, gilt das höchstens 24 Stunden. Kommt er nach mehr als 10 Minuten mit Alarm zurück, schaltet die App
        noch einmal alles aus.
        Antwortet ein Melder ohne Alarm 10 Minuten lang nicht, meldet die App auch das und schaltet deshalb nichts ab.
        Diese Meldungen lassen sich nicht abschalten. Richte unter <b>Einstellungen › Benachrichtigungen & E-Mail</b> einen Weg ein, sonst erfährst du nichts.
        <b>Das ersetzt keinen echten Rauchmelder</b>. Ein echter Rauchmelder gehört trotzdem in den Raum. ${TERMS_UNCHECKED}`,
        'rauchmelder rauch temperatur brand home assistant sicherheit',
          '#settings?g=power&f=smoke-form'],
    ['Drucker & Drucke', 'Wie behalte ich bei Projekten den Überblick?',
      `Mit der <b>Tafel</b> (ab Werk an, unter <i>Einstellungen › Funktionen</i> abschaltbar) unter <b>Mehr › Drucken › Tafel &amp; Kalender</b>
        (ohne „Ich verkaufe“: <b>Projekte: Tafel &amp; Kalender</b>): Projekte wandern durch die Spalten Anfrage →
        Angebot → In Druck → Fertig → Abgeholt/verschickt. Dazu passen <b>Kunden</b> mit Anschrift und Umsatz je Kunde
        (<i>Mehr › Geld › Kunden</i>).
        Gibt es zum Projekt eine Rechnung, nennt die Karte als offen, was auf der Rechnung noch fehlt.`, 'auftrag aufträge tafel kanban kunde verkauf anfrage',
          '#board'],
    ['Drucker & Drucke', 'Wie setze ich bei einem Druckwunsch einen Termin?',
      `Am angenommenen Wunsch steht <b>Fertig bis</b> mit dem Knopf <b>Termin eintragen</b> (später <b>Ändern</b>). Der Tag landet als Liefertermin im Projekt des
        Wunsches (die App legt das Projekt an, falls es noch keins gibt) und im Kalender. Der Gast kann beim Wunsch angeben, <b>bis wann er es gern hätte</b>. Beim
        Annehmen prüft die App, ob an dem Tag noch Platz ist, und schlägt sonst den nächsten freien Tag vor. Du übernimmst den Wunschtermin oder wählst einen anderen.
        Sobald dem angenommenen Wunsch ein Druck zugeordnet ist, steht am Wunsch <b>In Bearbeitung</b>, bei mehreren
        Teilen auch, wie viele fertig sind.
        <br>Gäste sehen im Gast-Zugang weder deinen Termin noch „In Bearbeitung“. Sie sehen dort den Stand ihres Wunschs, zum Beispiel „Angenommen“ oder
        „2 von 4 Teilen gedruckt“, und ihren eigenen Wunschtermin. Soll jemand den Liefertermin sehen, gib den <b>Stand-Link</b> des Projekts weiter (Funktion
        <b>Stand-Link für Kunden</b>). Unter <b>Einstellungen › Funktionen</b> kannst du <b>Termine am Druckwunsch</b> und <b>Wunsch „In Bearbeitung“</b> ausschalten.`,
          'wunsch termin fertig bis wunschtermin kalender in bearbeitung gast liefertermin auslastung', '#wishes'],
    ['Drucker & Drucke', 'Welche Ports braucht die App am Bambu-Drucker?',
      'Für die Fehlersuche im Netz oder in der Firewall: Port <b>8883</b> liest den Stand mit (MQTT), Port <b>990</b> überträgt Druckdateien (FTPS). ' +
        'Beide gehen nur vom Rechner der App zum Drucker.',
      'port ports 8883 990 mqtt ftps firewall verbindung fehlersuche', '#settings?g=printer'],
    ['Drucker & Drucke', 'Welche Projekte stehen auf der Tafel?',
      `Mit der Funktion <b>Tafel nur für ausgewählte Projekte</b> (Standard an) stehen nur Projekte auf der Tafel, bei denen im Projekt der Haken <b>Auf der Tafel zeigen</b>
        gesetzt ist (im Projekt am Haken ändern). Projekte aus Druckwünschen sind automatisch dabei. Legst du ein Projekt
        auf der Tafel an, ist der Haken gesetzt. Projekte, die du unter <b>Projekte</b> anlegst, stehen nicht darauf, außer bei der Nutzungsart „Ich
        verkaufe“. So bleiben Projekte wie eine
        Kalibrierung oder Rohre für den Eigenbedarf von der Tafel weg. Ausgeschaltet zeigt die Tafel wieder alle Projekte. Der <b>Kalender</b> gehört zur Tafel
        und schaltet sie mit ein.`,
          'tafel projekte auswählen haken auf der tafel zeigen kalender kosten projekt ausblenden', '#board'],
    ['Drucker & Drucke', 'Können Kunden den Stand ihres Projekts sehen?',
      `Ja, mit dem <b>Stand-Link</b> (Funktion, Standard aus): Im Projekt einen Link erzeugen und weitergeben. Darüber sehen sie ohne Anmeldung nur Name,
        Stand, Termin und Fortschritt, sonst nichts aus deiner Layerholm. Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr.
        Damit das von außen klappt, muss Layerholm von dort erreichbar sein.`,
          'gäste link kunde stand fortschritt teilen ohne anmeldung', '#projects'],
    ['Drucker & Drucke', 'Kann ich ein Angebot oder eine Rechnung als PDF schreiben?',
      `Ja, mit der Funktion <b>Angebot, Rechnung und Buchhaltung</b> (Standard aus): im Projekt „Angebot drucken“ bzw. „Rechnung stellen“, im Browser „Als PDF
        speichern“. Vorher unter <i>Einstellungen › Rechnungen &amp; Angebote</i> deine Angaben eintragen; die App zeigt dort, welche
        Pflichtangaben noch fehlen. Steht am Projekt ein vereinbarter Preis, nennen Angebot und Rechnung diesen Betrag, sonst nimmt das Angebot
        die Kalkulation.
        Eine Rechnung ohne Projekt: <i>Rechnungen › Neue Rechnung › Rechnung ohne Projekt</i>. ${TERMS_BILLING_BETA}`,
          'angebot rechnung pdf logo absender rechnungsnummer ohne projekt kunde berechnen', '#projects'],
    ['Drucker & Drucke', 'Was muss auf eine Rechnung?',
      'Nach § 14 UStG: Name und Anschrift von dir und vom Kunden, Steuernummer oder USt-IdNr., Rechnungsdatum, fortlaufende Nummer, Menge und Art der Leistung, ' +
        'Leistungsdatum, Netto, Steuersatz und Steuerbetrag; als Kleinunternehmer stattdessen der Hinweis auf § 19 UStG. ' +
        'Bis 250 € brutto (Kleinbetragsrechnung, § 33 UStDV) dürfen ' +
          'Kunde und Steuernummer fehlen, auch bei Kleinunternehmern (§ 34a UStDV). ' +
            'Bei steuerfreien Lieferungen ins Ausland gilt das nicht. ' +
            'Die App prüft das vor dem Stellen und druckt alles mit, dazu Fälligkeit und Bankverbindung. Keine Steuerberatung.',
            'pflichtangaben rechnung steuernummer leistungsdatum kleinbetrag 19 ustg kleinunternehmer', '#settings?g=invoice&f=biz-form'],
    ['Drucker & Drucke', 'Kann ich eine Rechnung nachträglich ändern?',
      `Nicht direkt: Eine gestellte Rechnung bleibt, wie sie ist (eingefroren). Für einen falschen Betrag oder einen zurückgegebenen Kauf: Beleg öffnen ›
        <b>Stornieren</b> (mit Grund). Es entsteht eine Stornorechnung mit eigener Nummer, das Projekt ist danach wieder frei; Preis korrigieren und neu stellen.
        Für einen Teilbetrag (z. B. Preisnachlass): <b>Gutschrift</b>. Wurde die Rechnung gemahnt, entfallen mit dem Storno auch die
        Mahngebühren; schon gezahlte Gebühren erstattest du mit auf dem Stornobeleg. Nur mit dem Haken „Mahngebühren (Betrag) einbehalten (Kunde war im Verzug)“
        bleiben sie stehen. Kam auf die stornierte Rechnung schon Geld, führt die App das Projekt nicht mehr als offen; was du noch
        zurückzahlen musst, steht beim Beleg als „Erstattung offen“. Kam noch nichts, bleibt der vereinbarte Preis offen.`,
        'rechnung ändern korrigieren gesperrt storno stornorechnung gutschrift nachträglich', '#invoices?f=ledger-book'],
    ['Drucker & Drucke', 'Wie mahne ich eine überfällige Rechnung?',
      'Unter <i>Rechnungen › Mahnungen</i> stehen alle überfälligen Rechnungen mit der nächsten Stufe: <b>Zahlungserinnerung</b>, dann <b>1. Mahnung</b>, dann <b>2. ' +
        'Mahnung</b>. „Fällig“ heißt, die eingestellte Wartezeit seit Fälligkeit bzw. seit der letzten Mahnung ist um. Mahnung erstellen › als PDF herunterladen oder per ' +
          'E-Mail schicken. Wartetage und Gebühren je Stufe sowie die Zahlungsfrist stellst du dort unten ein (höchstens drei Werte, ganze Tage, nicht fallend, z. B. 7; 14; ' +
            '21; die App kappt Gebühren über der Höchstgrenze); Gebühren früherer Mahnungen stehen mit auf der nächsten. Ist die ' +
            'Rechnung bezahlt, verschwindet sie aus der Liste. Eine Mahnung ist erst nach dem Fälligkeitstag möglich; ' +
            'die App mahnt keine stornierte Rechnung. <b>Mahngebühren:</b> Die Zahlungserinnerung ist immer gebührenfrei. Privatkunden und Vereine zahlen ' +
            'nur tatsächliche Kosten, alle Gebühren einer Rechnung zusammen höchstens 5 €. Bei Firma oder Behörde gilt einmal je Rechnung die Pauschale nach ' +
            '§ 288 Abs. 5 BGB, höchstens 40 €. Welche Art ein Kunde ist, wählst du in der Kundenkarte unter <b>Kundenart</b> (privat, Firma, Verein, Behörde; ' +
            'Vorgabe privat); die App rät das nicht aus Name oder Angaben. Fenster, Liste, Mail und PDF nennen denselben offenen Betrag samt ' +
            'Mahngebühren. Keine Rechtsberatung. ' + TERMS_BILLING_BETA,
      'mahnung mahnen mahnstufen höchstens drei zahlungserinnerung überfällig mahngebühr pauschale 40 euro 288 bgb kundenart verein firma behörde privatkunde', '#dunnings'],
    ['Drucker & Drucke', 'Wie trage ich ein, dass eine Rechnung bezahlt ist?',
      `<i>Mehr › Geld › Rechnungen</i> (Rechnungsausgangsbuch) oder im Projekt den Beleg antippen › Betrag, Datum und Art (Überweisung, Bar, PayPal …) › „+ Zahlung
        eintragen“. Teilzahlungen gehen auch. Sind Mahngebühren offen, schlägt die App Rechnung und Gebühr als eine Summe vor. Buch sie so, wie sie
        auf deinem Konto steht. Fragt die App nach dem Datum, prüfe das Jahr: Die Jahresliste zählt die Zahlung für das eingetragene Jahr.
        Ist alles bezahlt, steht das Projekt auf „bezahlt“. War das Projekt schon bezahlt, als du die Rechnung stellst, steht darauf
        „Betrag erhalten am …“. Falsch erfasst? „Zurücknehmen“ (nur Admin) bucht die Zahlung mit
        Grund gegen; die App löscht nichts. Steht auf der Rechnung „Betrag erhalten“, fragt sie vorher nach:
        Storniere die Rechnung dann und stell sie neu.
        Überfällige Rechnungen sind markiert; die Liste lässt sich nach offen/bezahlt filtern und als CSV speichern.`,
            'bezahlt zahlung eintragen offen überfällig rechnungsausgangsbuch buchhaltung teilzahlung', '#invoices'],
    ['Drucker & Drucke', 'Brauche ich eine E-Rechnung (XRechnung)?',
      'Empfangen können müssen sie seit 2025 alle Unternehmen. Ausstellen müssen sie bei Rechnungen an Firmen im Inland ab 2027 Unternehmen mit mehr als 800.000 € ' +
        'Vorjahresumsatz, ab 2028 alle, ausgenommen Kleinunternehmer, Kleinbeträge bis 250 € und Rechnungen an Privatleute. Bei jedem Beleg (auch Storno und Gutschrift) ' +
          'gibt es „XRechnung“ (nur Daten, für Behörden) ' +
          'und „ZUGFeRD“ (PDF mit Daten, für Firmen). Dafür braucht es deine E-Mail und ' +
          'Telefonnummer sowie E-Mail und Anschrift des Kunden. Ein PDF ist keine E-Rechnung. Keine Steuerberatung.',
            'xrechnung e-rechnung zugferd xml elektronische rechnung pflicht 2027 2028', '#invoices?f=ledger-book'],
    ['Drucker & Drucke', 'Wie lange muss ich Rechnungen aufbewahren, und wer kümmert sich darum?',
      `Du selbst. In Deutschland sind Rechnungen und Buchungsbelege in der Regel <b>8 Jahre</b>, Bücher, Aufzeichnungen und Jahresabschlüsse
        <b>10 Jahre</b> aufzubewahren: unverändert und jederzeit lesbar. Was genau für dich gilt, sagt dir deine Steuerberaterin oder dein Steuerberater (keine
        Rechtsberatung). Die App hilft: nächtliche Sicherung, <i>Kopie auf Netzlaufwerk / NAS</i> und das <b>Belegarchiv</b>. Das ersetzt aber nicht, dass du die
        Sicherungen prüfst und aufhebst.`,
            'aufbewahrung aufbewahren 8 jahre 10 jahre gobd archiv belege steuerberater verantwortung', '#settings?g=backup&f=receipt-archive-settings'],
    ['Drucker & Drucke', 'Was macht das Belegarchiv?',
      'Mit der Funktion <b>Belegarchiv</b> (Einstellungen › Funktionen, Standard aus) legt die App jeden Beleg als Datei auf dem NAS ab: Rechnung, Storno, Gutschrift und ' +
        'Mahnung als PDF; je nach <i>Rechnungsangaben › E-Rechnung</i> zusätzlich als XRechnung (XML) oder gleich als ZUGFeRD-PDF, in <code>Belege\\2026</code> usw. ' +
          'Dateinamen: Datum, Art und Nummer, z. B. <code>2026-03-14_Rechnung_2026-012.pdf</code>. Die App <b>überschreibt nie</b> eine Datei, die schon dort liegt; hat sie ' +
            'einen anderen Inhalt, meldet die App das. Zusätzlich sichert sie Kunden, Projekte mit Kunde und das Rechnungsausgangsbuch als CSV in ' +
              '<code>Kundendaten\\Datum_Uhrzeit</code>, wegen des Datenschutzes nur so viele Stände wie eingestellt. Ziel: wie die <i>Kopie auf Netzlaufwerk</i> oder ein ' +
                'eigenes. Wann: Belege nach jedem neuen Beleg, täglich oder wöchentlich; Kundendaten täglich oder wöchentlich; dazu „Jetzt sichern“. Fehler kommen als ' +
                  'Benachrichtigung „Belegarchiv“.', 'belegarchiv archiv nas freigabe pdf xrechnung zugferd kundendaten csv ablage überschreiben',
                    '#settings?g=backup&f=receipt-archive-settings'],
    ['Drucker & Drucke', 'Wie schreibe ich eine Rechnung ins Ausland?',
      'Trag in der Kundenkarte das Land ein (und bei Firmen die USt-IdNr.). Beim Stellen schlägt die App die Steuerart vor: <b>Firma in einem anderen EU-Land mit ' +
        'USt-IdNr.</b> → steuerfreie innergemeinschaftliche Lieferung; <b>Kunde außerhalb der EU</b> → steuerfreie Ausfuhrlieferung; <b>Privatkunde in der EU</b> → normal ' +
          'mit deutscher Umsatzsteuer. Steuerfrei heißt: Der vereinbarte Preis ist der Nettobetrag. Für die Lieferung in ein anderes EU-Land brauchen du und der Kunde je ' +
          'eine USt-IdNr. ' +
            'Innergemeinschaftliche Lieferungen gehören in die Zusammenfassende Meldung ans BZSt, für die Ausfuhr brauchst du einen Nachweis (z. B. Zoll-/Postbeleg). Keine ' +
              'Steuerberatung.', 'ausland eu österreich schweiz reverse charge innergemeinschaftlich ausfuhr export ust-idnr steuerfrei', '#invoices?f=ledger-book'],
    ['Drucker & Drucke', 'Wie sind Kunden- und Rechnungsnummern aufgebaut?',
      `<b>Kundennummer:</b> K0001, K0002 …; die App vergibt sie beim Anlegen, fest und nie doppelt (auch nicht nach dem Löschen).
        <b>Rechnungsnummer:</b> Jahr-laufende Nummer, z. B. 2026-001; jedes Jahr beginnt wieder bei 001. Rechnungen, Stornorechnungen und Gutschriften teilen sich
        den Nummernkreis, die App vergibt keine Nummer zweimal.`, 'kundennummer rechnungsnummer aufbau nummernkreis', '#customers'],
    ['Drucker & Drucke', 'Welche Kundendaten kann ich speichern?',
      'Die E-Mail-Adresse trägt nur ein Admin ein oder ändert sie. ' +
        'In der Kundenkarte: Name/Firma/Verein, Ansprechpartner, Straße und Nr., PLZ, Ort, Land, E-Mail, Telefon, USt-IdNr., Leitweg-ID/Ihr Zeichen und Notizen. Dazu zeigt ' +
        'sie Projekte, alle Belege und was bezahlt bzw. offen ist. Die Daten bleiben auf deinem Server.', 'kunde kundendaten crm adresse kundenkarte', '#customers'],
    ['Drucker & Drucke', 'Kann ich abrechnen, wer wie viel gedruckt hat?',
      `Ja, mit <b>Verbrauch je Person</b> (Funktion, Standard aus): Im Druck „Für wen“ wählen. Unter <b>Mehr › Auswertung › Druckstatistik › Je
        Person</b> stehen dann Drucke, Filament und Kosten je Person.`, 'person familie verein abrechnen für wen verbrauch', '#print-tools'],
    ['Drucker & Drucke', 'Bekomme ich eine Liste meiner Einnahmen und Ausgaben?',
      'Mit der Funktion <b>Einnahmen und Ausgaben im Jahr</b> (Standard aus) unter <i>Einstellungen › Datensicherung &amp; Export</i>: eine CSV mit Zahlungen zu Rechnungen, ' +
        'bezahlten Projekten ohne gültige Rechnung (auch nach einem Storno), ' +
        'Kosten und gekauften Rollen. Deckt gezahltes Geld nach einer Gutschrift eine Mahngebühr, sinkt die USt in einer Zeile „Korrektur“ mit 0&nbsp;€ Betrag. ' +
        'Zählt es nach einer Rücknahme wieder zur Rechnung, erhöht eine solche Zeile die USt. ' +
        'Ab 2027 gleicht eine solche Zeile auch einen Cent Rundung aus. Gekaufte Drucker und AMS stehen nicht in der Liste. ' +
        'Das ist eine Aufstellung, <b>keine Steuerberatung</b>.', 'einnahmen ausgaben jahr steuer csv liste', '#settings?g=backup'],

    ['Warteschlange & Druckordner', 'Wie viele Teile eines Projekts sind schon fertig?',
      `Mit der <b>Stückliste je Projekt</b>: Die geplanten Dateien mit Anzahl zeigen z. B. „7 von 14 Teilen fertig“; die App zählt gelungene Drucke im Projekt mit
        passendem Namen. Mit dem <b>Liefertermin</b> im Projekt erinnert dich die App ab 2 Tagen vorher, oder früher, wenn die restliche Druckzeit knapp wird.`,
          'stückliste teile fertig projekt liefertermin termin erinnerung', '#projects'],
    ['Warteschlange & Druckordner', 'Was mache ich, wenn eine Farbe für den nächsten Druck nicht in der Mehrfarb-Einheit ist?',
      'Mit der Funktion <b>Rollentausch vor dem Druck</b> schlägt die Warteschlange die passende Rolle aus dem Lager vor und nennt das Fach, das dafür frei werden kann.',
        'rollentausch farbe fehlt ams tauschen warteschlange', '#printer?t=queue'],
    ['Warteschlange & Druckordner', 'Kann ich Zeiten festlegen, in denen nicht gedruckt wird?',
      `Ja, <b>Ruhezeiten je Drucker</b> unter <i>Einstellungen › Drucker & Mehrfarb-Einheiten</i>. Der Zeitplan der Warteschlange hält sich daran, und startet ein
      Druck in der Ruhezeit,
        gibt es einen Hinweis.`, 'ruhezeit nacht nicht drucken zeitplan', '#settings?g=printer&f=quiet-form'],
    ['Warteschlange & Druckordner', 'Wann drucke ich am besten mit Sonnenstrom?',
      'Mit der Funktion <b>Drucken mit Sonnenstrom</b> zeigt der Zeitplan, wie viel eines langen Drucks in die Sonnenstunden fällt, und schlägt einen besseren Start vor.',
        'pv sonne solar sonnenstrom photovoltaik start zeitplan', '#printer?t=queue'],

    ['Einkauf', 'Kann ich die Sendungsnummer zu einer Bestellung speichern?',
      `Ja, mit der Funktion <b>Sendungsverfolgung für Unterwegs</b> (Standard aus): <i>Einkauf › Unterwegs › Erwartet am / Sendung</i>: Sendungsnummer eintragen, die App
        erkennt den Paketdienst (DHL/Deutsche Post, DPD, Hermes, GLS, UPS, FedEx, Amazon, sonst ein Sammeldienst). Ein Tipp öffnet die Seite des Paketdienstes. Die
        App fragt nichts ab.`, 'sendung sendungsnummer paket tracking dhl dpd hermes gls ups', '#goods-receipt'],

    ['Benachrichtigungen & Telegram', 'Kann der Bot auch in unserer Familien- oder Werkstatt-Gruppe antworten?',
      'Ja, mit der Funktion <b>Telegram-Gruppe</b> (Standard aus): Bot in die Gruppe holen (Gruppe › Mitglieder hinzufügen › Bot suchen), dort <b>von deinem eigenen ' +
        'Telegram-Konto</b> <code>/gruppe</code> schreiben (von anderen nimmt der Bot das nicht an) und in der App unter <i>Einstellungen › Benachrichtigungen & E-Mail › ' +
          'Telegram-Gruppe</i> bestätigen. ' +
          'Der Kasten erscheint, sobald du dort Telegram als Dienst gewählt hast. ' +
          'In der Gruppe gehen nur /drucker, /bestand, /rolle, /ams, /warteschlange, /knapp und /wuensche; ' +
            'es gibt kein Kamerabild, keine Kosten, ' +
            'kein Protokoll, keine KI und keine Dateien. Ausgewählte Meldungsarten kommen zusätzlich in die Gruppe, aber ohne Knöpfe zum Buchen und ohne Fotos. Vorausgewählt ' +
              'sind Druck fertig, Trocknen fertig, Druckerfehler, Druckwunsch und Monatsbericht. ' +
                'Sicherheitsmeldungen kommen immer in die Gruppe.', 'telegram gruppe familie werkstatt bot gruppe',
                '#settings?g=notify&f=tg-group-box'],
    ['Benachrichtigungen & Telegram', 'Kann ich eine Druckdatei per Telegram schicken?',
      `Ja (Funktion <b>Druckdatei per Telegram</b>): eine geslicte Datei (.gcode.3mf, .3mf, .gcode oder .bgcode, bis 20 MB; mehr lässt Telegram für Bots nicht zu)
        an den Bot schicken. Sie liegt danach in der Warteschlange. Das geht nur aus deinem eigenen Chat mit dem Bot, nicht aus einer Gruppe.`,
          'telegram datei schicken gcode 3mf warteschlange 20 mb', '#printer?t=queue'],
    ['Benachrichtigungen & Telegram', 'Was steht im Monatsbericht?',
      `Am 1. des Monats ab 9 Uhr kommt als Meldung (Telegram, ntfy oder E-Mail) eine Zusammenfassung
        des Vormonats: Drucke und Fehldrucke, Stunden, Filament je Material, Druckkosten,
        häufigste Modelle, gekaufte und leer gedruckte Rollen, sonstige Ausgaben (auch Hotends,
        Druckplatten, Wartung und nicht verteilter Versand), Zahlungseingänge (auf Rechnungen
        und von bezahlten Projekten ohne Rechnung) und der Lagerbestand. Unter
        <i>Einstellungen › Datensicherung &amp; Export</i> gibt es <i>Letzten Monat ansehen</i> und <i>Jetzt schicken</i>; abbestellen über die Benachrichtigungsart
        „Monatsbericht“.`, 'monatsbericht bericht monat zusammenfassung statistik', '#settings?g=backup&f=mb-show'],

    ['Sicherheit & Daten', 'Wie prüfe ich, ob meine Sicherung in Ordnung ist?',
      `Das macht die App selbst (Funktion <b>Sicherung prüfen</b>, Standard an): Einmal pro Woche spielt sie die neueste nächtliche Sicherung in eine Kopie ein,
        öffnet sie nur lesend und prüft, ob die Datei heil ist, die wichtigsten Tabellen da sind und die Zahlen zum laufenden Stand passen (verschlüsselte Pakete prüft
          sie ohne Passwort nur im Aufbau). Ist sie kaputt, kommt eine Meldung
        („Sicherung fehlgeschlagen oder beschädigt“) und sofort eine neue Sicherung, die ebenfalls geprüft wird; ältere Sicherungen bleiben. Das Ergebnis steht unter
        <i>Einstellungen › Datensicherung &amp; Export</i>, dort auch <b>Jetzt prüfen</b>.`, 'sicherung prüfen backup test kaputt beschädigt wiederherstellen',
              '#settings?g=backup&f=backup-check'],
    ['Sicherheit & Daten', 'Wie bekomme ich alle meine Daten als Excel?',
      `<i>Einstellungen › Datensicherung &amp; Export</i> › <b>Alles als ZIP (Excel + CSV)</b> (nur Admins): eine Excel-Mappe mit einem Blatt je Bereich (Rollen,
        Drucke, Ausgaben, Projekte …) und dieselben Daten als CSV (Semikolon, UTF-8), dazu eine LIESMICH.txt. Nicht dabei sind Zugangsdaten, Benutzer, Fotos und
        Druckdateien. Zum Wiederherstellen dient die <b>Datensicherung</b>.`, 'export excel csv zip alles daten herunterladen', '#settings?g=backup'],
    ['Sicherheit & Daten', 'Wie zeige ich Layerholm auf meinem Home-Assistant-Dashboard?',
      `<i>Einstellungen › Home Assistant</i> › <b>Statuskarte für HA</b> erzeugt den Text für eine Dashboard-Karte. In Home Assistant: Dashboard bearbeiten ›
        <i>Karte hinzufügen › Manuell</i> und den Text einfügen. Voraussetzung ist, dass Layerholm schon Sensoren an Home Assistant sendet.`,
          'home assistant dashboard karte statuskarte lovelace', '#settings?g=homeassistant'],
    ['Sicherheit & Daten', 'Wie melde ich mich mit Fingerabdruck oder Gesicht an (Passkey)?',
      `Leg einen Passkey an: <b>Einstellungen › Konto &amp; Benutzer</b>
        (ohne Admin-Recht <i>Mein Konto</i>) › <b>Passkeys</b> › <b>+ Passkey hinzufügen</b>. Danach tippst du bei der
        Anmeldung auf <b>Mit Passkey anmelden</b>. Dein Passwort gilt weiter. Passkeys gehen nur über <code>https://</code> mit einem Namen oder auf dem Rechner der App
        selbst (<code>localhost</code>), nicht über eine IP-Adresse, und gelten nur unter der Adresse, unter der du sie angelegt hast. Von außen meldet sich mit Passkey nur
        an, wer die Zwei-Faktor-Anmeldung eingerichtet hat. Gibt ein Admin deinem Konto ein neues Passwort oder setzt die Zwei-Faktor-Anmeldung zurück, löscht die App
        deine Passkeys und trennt deine verbundenen Assistenten.`,
        'passkey fingerabdruck gesicht face id pin anmelden ohne passwort biometrie', '#settings?g=account'],
    ['Sicherheit & Daten', 'Kann ich einem Benutzer nur bestimmte Bereiche erlauben?',
      `Ja. Ein Admin öffnet den Benutzer unter <b>Einstellungen › Konto &amp; Benutzer</b> und klappt <b>Rechte je Bereich</b> auf: Drucker steuern, Drucke und Wartung
        erfassen, Lager ändern, Einkauf und Ausgaben, Kunden, Namen und Rechnungen, Preise und Kosten sehen, Druckwünsche bearbeiten. Je Bereich wählst du <i>Wie die
        Rolle</i>, <i>Erlaubt</i> oder <i>Nicht erlaubt</i>. <i>Erlaubt</i> gibt höchstens, was die Werkstatt darf. Benutzer, Sicherung, Verschlüsselung, Zugriff von außen
        und Einstellungen bleiben beim Admin.`,
        'rechte bereich benutzer rolle erlauben verbieten werkstatt nur ansehen preise kunden', '#settings?g=account&f=usr-add'],
    ['Sicherheit & Daten', 'Kann ich einen KI-Assistenten ohne API-Schlüssel verbinden?',
      `Ja, mit der Funktion <b>Assistenten mit Anmeldung verbinden</b> (Standard aus). Sie braucht die KI-Assistent-Schnittstelle. Unter <b>Einstellungen ›
        Datensicherung &amp; Export</b> steht bei <i>Verbundene Assistenten</i> die Adresse. Trag sie im Assistenten ein, klick dort auf „Verbinden“ und tippe als Admin auf
        <b>Erlauben</b>. Das geht nur über <code>https://</code>, von außen nur mit eingeschaltetem Zugriff von außen. Der Anbieter des Assistenten erhält, was der
        Assistent abfragt. Mit <b>Trennen</b> nimmst du den Zugriff sofort zurück. Er endet auch,
        wenn das Konto ein neues Passwort bekommt, ein Admin die Zwei-Faktor-Anmeldung zurücksetzt, jemand das Konto löscht oder ihm die Admin-Rolle nimmt,
        und nach 90 Tagen ohne Nutzung. Mit einem echten Assistenten ist das noch nicht erprobt.`,
        'ki assistent claude verbinden anmeldung oauth ohne schlüssel trennen mcp', '#settings?g=backup&f=api-settings'],
    ['Drucker & Drucke', 'Wie buche ich einen Markttag?',
      `Mit der Funktion <b>Marktverkauf</b> (Standard aus, nur bei „Ich verkaufe“, braucht Fertige Teile). Unter <b>Lager › Fertige Teile</b> tippst du auf <b>＋ Markt</b> und
        packst die Kiste. Dazu gibt es <b>Packliste</b> und <b>Preisschilder</b>. Abends tippst du auf <b>Abrechnen</b>, zählst den Rest, prüfst die Vorschau und tippst auf
        <b>Abschließen</b>. Die App bucht die Summe des Tages, nicht den einzelnen Verkauf. Sie ist keine Kasse und schreibt keinen Beleg.`,
        'markt marktverkauf kiste stand flohmarkt abrechnen kasse preisschild', '#products'],
    ['Drucker & Drucke', 'Wie rechne ich Lackieren, Schleifen oder Zusammenbauen ein?',
      `Mit der Funktion <b>Arbeitsschritte mit Zeit</b> (Standard aus, braucht die Kalkulation). Im gespeicherten Projekt tippst du unter <b>Arbeitsschritte</b> auf
        <b>+ Schritt</b> und trägst Name, Minuten und Anzahl ein. Die Summe zählt als eigene Arbeit. Auf Angebot, Rechnung und Stand-Link stehen die Schritte nur, wenn du
        im Projekt <b>Schritte auf Angebot und Rechnung nennen</b> ankreuzt.`,
        'arbeitsschritte lackieren schleifen kleben montage nacharbeit zeit minuten kalkulation', '#projects'],
    ['Erste Schritte', 'Was macht Strg+K?',
      `Strg+K (Mac: Cmd+K) oder <b>/</b> öffnet die Suche als Fenster: Seiten, Rollen, Projekte, Drucker und Einstellungen. <b>?</b> zeigt alle Tastenkürzel. In
        Eingabefeldern schreiben die Tasten wie immer. Abschalten kannst du das unter <b>Einstellungen › Funktionen</b> (<i>Schnellsuche und Tastenkürzel</i>).`,
        'strg k cmd suche schnellsuche tastenkürzel tastatur', '#settings?g=features&f=f_quick_search'],
    ['Warteschlange & Druckordner', 'Kann ich mehrere Drucker auf einmal starten?',
      `Ja, auf eigene Gefahr, mit der Funktion <b>Mehrere Drucker auf einmal starten</b> (Standard aus). Sie braucht das direkte Senden an deine Drucker. In der
        Warteschlange tippst du auf <b>Mehrere starten</b>. Die App schlägt je freiem Drucker einen Eintrag vor. Hak je Drucker <b>Bett ist frei</b> an; die App startet
        dann nacheinander. Ungeprüft an echten Geräten.`,
        'mehrere starten gleichzeitig druckfarm bett frei stapel', '#printer?t=queue'],
    ['Drucker & Drucke', 'Was ist die Bediener-Ansicht?',
      `Eine große Seite für die Person am Drucker (Funktion <b>Bediener-Ansicht am Drucker</b>, Standard aus, braucht Warteschlange und Werkstatt-Tablet). Sie zeigt, was
        läuft, was als Nächstes kommt und die Schritte zum Abhaken; die Rolle prüfst du per Scan. Du erreichst sie auf der Druckerseite über <b>Bediener-Ansicht</b>,
        über den QR-Aufkleber des Druckers und das Werkstatt-Tablet. <b>Starten …</b> erscheint nur, wenn die App an den Drucker senden darf. Ungeprüft an echten Geräten.`,
        'bediener ansicht tablet drucker personal aushilfe große anzeige abhaken', '#printer'],
    ['Drucker & Drucke', 'Wie berücksichtige ich abrasives Filament wie Carbon oder Glasfaser?',
      `Schalte die Funktion <b>Höherer Verschleiß</b> ein (Standard aus). Carbon, Glasfaser, Leucht- und Metallfilament zählen dann bei neuen Drucken stärker: im Preis und
        bei der Düsen-Wartung. Die beiden Faktoren stehen unter <b>Einstellungen › Preise für die Berechnung</b>. Steckt eine weiche Edelstahl-Düse im Drucker, warnt das
        Druckfenster.`,
        'abrasiv carbon cf gf glasfaser glow metall düse verschleiß gehärtet', '#settings?g=features&f=f_abrasive_wear'],
    ['Lager & Rollen', 'Kann ich einen Lagerort in Fächer teilen?',
      `Ja, mit der Funktion <b>Fächer in einem Lagerort</b>. Öffne den Lagerort unter <b>Einstellungen › Lager › Lagerorte</b> und trag bei <b>Fächer</b> die Zahl ein. Jede
        Rolle liegt dann in einem Fach oder nur am Ort. Im Lager siehst du die Fächer und ziehst Rollen an einen anderen Platz, oder du tippst erst die Rolle und dann das
        Fach an.`,
        'fächer fach regal lagerort einteilen platz nummer verschieben', '#settings?g=stock&f=loc-list'],
);
