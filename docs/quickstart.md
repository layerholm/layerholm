<!--{div .md-only}-->

# Layerholm: Schnellstart

Was hier steht: die erste halbe Stunde mit Layerholm, von der Installation bis zum ersten Druck, auf vier Seiten. Was woanders steht: Einzelheiten zur Installation in [setup.md](setup.md), die Bedienung in [handbook.md](handbook.md).

<!--{/div}-->

<!--{section .kap .qs #s1}-->

<!--{div .qs-head}-->

<b>Layerholm: Schnellstart</b>
In vier Schritten von nichts bis zum ersten gebuchten Druck. Stand Januar 2027.

<!--{/div}-->

Layerholm ist eine App für deine 3D-Druck-Werkstatt. Du siehst darin, welche Filamentrollen du hast, wie viel noch drauf ist und was deine Drucke kosten. Die App läuft auf einem Rechner bei dir zu Hause, der an bleibt, solange du sie nutzt. Du bedienst sie im Browser, am PC oder am Handy.

## 1. Installieren und anmelden

Lade die Datei für dein System von **github.com/layerholm/layerholm** unter „Releases“. Dann nimm **eine** Zeile:

<table class="t qs-steps">
  <tr><th>Du hast</th><th>So geht’s</th></tr>
  <tr><td><b>Windows-PC</b></td><td><code>Layerholm-Setup.exe</code> doppelklicken. Bei „Der Computer wurde durch Windows geschützt“: <b>Weitere Informationen</b>, <b>Trotzdem ausführen</b>. Dann <b>Ja</b>, <b>Ich akzeptiere die Vereinbarung</b>, <b>Weiter</b> bis <b>Installieren</b>. Auf der letzten Seite auf <b>Fertigstellen</b> klicken.</td></tr>
  <tr><td><b>Proxmox</b><br><span class="small">Software für kleine Server</span></td><td><code>proxmox-install.sh</code> und <code>layerholm.tar.gz</code> in den Ordner <code>/root</code> kopieren. In der Shell (Befehlsfenster) des Knotens <code>bash proxmox-install.sh</code> eingeben, bei jeder Frage Enter drücken.</td></tr>
  <tr><td><b>Linux</b><br><span class="small">Debian, Ubuntu, Raspberry Pi</span></td><td><code>layerholm.tar.gz</code> kopieren, dann <code>tar -xzf layerholm.tar.gz</code> und <code>sudo bash layerholm/install.sh</code>. Auf einem Raspberry Pi noch nicht geprüft.</td></tr>
  <tr><td><b>Docker</b><br><span class="small">auch auf einem NAS</span></td><td><code>layerholm.tar.gz</code> entpacken, im Ordner <code>layerholm</code> zuerst <code>docker compose pull</code>, dann <code>docker compose up -d</code> ausführen. Den Code zeigt <code>docker compose logs layerholm</code>. Auf einem NAS noch nicht geprüft.</td></tr>
  <tr><td><b>Home Assistant</b></td><td><i>Einstellungen › Apps › App installieren › ⋮ › Repositories</i> (früher Add-ons: <i>Einstellungen › Add-ons › Add-on-Store › ⋮ › Repositories</i>), <code>https://github.com/layerholm/layerholm</code> eintragen, Layerholm installieren und starten. Der Code steht im Reiter <i>Protokoll</i>.</td></tr>
</table>

<!--{div .small}-->

Mehr zu jedem System: Heft „Installation und Einrichtung“, Kapitel 2, 4 und 5.

<!--{/div}-->

<!--{div .qs-side}-->

<!--{div}-->

**Dann bei allen Systemen:**

1. Öffne im Browser die Adresse, die die Installation nennt, meist `http://layerholm.local:3000`. Geht das nicht, nimm die IP-Adresse des Rechners, z. B. `http://192.168.1.50:3000`. Am Windows-PC öffnet sich Layerholm nach dem Setup von allein.
2. Gib den **Einrichtungscode** ein und tippe auf **Weiter**. Nach dem Windows-Setup steht er schon da. Linux und Proxmox nennen ihn am Ende samt fertigem Link.
3. Gib deinen Namen und zweimal dasselbe Passwort ein (mindestens 8 Zeichen) und tippe auf **Konto anlegen**.

<!--{/div}-->

<div class="qs-shots">
  <figure class="mob"><img src="../booklets/images/mob-start-code.jpg" alt="Bildschirm mit dem Feld Einrichtungscode"><figcaption><span class="chip m">1</span> Code eingeben (Beispiel)</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-account.jpg" alt="Bildschirm zum Anlegen des Admin-Kontos"><figcaption><span class="chip m">2</span> Dein Konto anlegen</figcaption></figure>
</div>

<!--{/div}-->

<!--{/section}-->

<!--{section .kap .qs #s2}-->

## 2. Assistent, Tour und Drucker

Nach dem Konto startet der **Einrichtungsassistent**. Er führt dich in fünf Schritten durch den Anfang:

1. **Was möchtest du nutzen?** Lass *Nur für mich* stehen und tippe auf **Weiter**.
2. **Drucker verbinden:** Tippe auf **Drucker im Netz suchen** und wähle deinen Drucker. Findet die Suche nichts, tippe auf **Von Hand eintragen**. Dann **Weiter**.
3. **Aufs Handy holen:** Scanne den Code mit dem Handy, wenn du Layerholm dort nutzen willst. **Weiter**.
4. **Sicherung:** Tippe auf **Später entscheiden**.
5. **Erste Rolle:** Tippe auf **Los geht’s**.

<!--{div .tip tight}-->
**Die Tour zeigt dir die App.** Nach dem Assistenten fragt Layerholm: „Soll ich dir die App kurz zeigen?“ Tippe auf **Ja**. In sieben kurzen Schritten siehst du, wo alles liegt. Die Tour ändert nichts an deinen Daten. Später startest du sie über das **?** oben mit **Tour starten**.
<!--{/div}-->

**Beispiel Bambu Lab.** Nach dem Assistenten öffnet sich die Karte deines Druckers. Das brauchst du vom Display des Druckers (*Einstellungen › Netzwerk* bzw. *Gerät*):

- **IP-Adresse** (die Adresse des Druckers in deinem Netz),
- **Seriennummer**,
- **Zugangscode** (LAN-Zugangscode, acht Zeichen).

Fülle **Name**, **Modell** und diese Felder aus. Hat die Suche den Drucker gefunden, fehlt nur der Zugangscode. Tippe auf **Speichern & verbinden**. Kurz darauf steht oben in der Druckerkarte **verbunden**. Lehnt der Drucker ab, obwohl der Code stimmt, schalte am Drucker den **LAN-Modus mit Entwicklermodus** ein (Betrieb nur im eigenen Netz, Befehle von außen erlaubt). Dann funktionieren die Bambu-Cloud und die App Bambu Handy nicht mehr.

**Andere Drucker**, das legst du bereit:

- **Klipper:** die IP-Adresse und, falls dein Drucker einen verlangt, den API-Key (Schlüssel für Programme).
- **OctoPrint:** die Adresse und den API-Key aus den OctoPrint-Einstellungen.
- **Prusa:** die IP-Adresse sowie Benutzer und Passwort von PrusaLink (am Display).
- **Creality K1/K2 ohne Root, Raise3D, Elegoo, Flashforge:** erst unter *Einstellungen › Funktionen* einschalten. Elegoo und Flashforge sind Beta, nur lesen, ungeprüft.

An echten Geräten geprüft ist bisher nur der Bambu H2C, der Creality K2 teilweise. Ohne Drucker kannst du Layerholm als Filamentlager nutzen.

<div class="qs-shots three">
  <figure class="mob"><img src="../booklets/images/mob-start-assistant.jpg" alt="Assistent, Schritt 2: Drucker verbinden"><figcaption><span class="chip m">1</span> Assistent: suchen oder von Hand</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-tour.jpg" alt="Die Tour, Schritt 1 von 7: Lager und neue Rolle"><figcaption><span class="chip m">2</span> Die Tour durch die App</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-printer.jpg" alt="Druckerkarte mit IP-Adresse, Seriennummer und Zugangscode"><figcaption><span class="chip m">3</span> Druckerkarte (Beispielwerte)</figcaption></figure>
</div>

<!--{/section}-->

<!--{section .kap .qs #s3}-->

## 3. Erste Rolle anlegen

1. Tippe unter der Druckerkarte auf **Erste Rolle anlegen →** und auf der nächsten Seite noch einmal auf **Erste Rolle anlegen**. Später findest du das unten unter **Lager** mit **+ Einzelne Rolle**.
2. Trage **Hersteller**, **Material** und **Farbe** ein. Das **Rollengewicht** steht auf 1 kg.
3. Ist die Rolle schon angebrochen, trag bei **Restgewicht (g)** ein, wie viel Filament noch drauf ist. Ist es deutlich mehr, als auf die Rolle passt, fragt die App nach.
4. Wähle bei **Lagerort** den Eintrag **+ Neuer Lagerort …**, gib ihm einen Namen (z. B. „Regal Keller“) und tippe auf **Anlegen**. Für die Fächer des AMS brauchst du keinen Lagerort.
5. Tippe auf **Speichern**.

**Fach zuordnen.** Ein **Fach** ist ein Platz im AMS, der Mehrfarb-Einheit von Bambu Lab. Der Drucker nennt es „Slot“. Die Fächer erscheinen, sobald die App den Drucker erreicht.

1. Tippe unten auf **AMS**.
2. Tippe im Bild auf das Fach, in dem die Rolle steckt.
3. Tippe auf deine Rolle.

Fragt die App **Rolle im AMS erkannt**, achte auf das genannte Fach. Ist es das deiner Rolle, tippe sie an oder, wenn sie noch fehlt, auf **Rolle anlegen** (bei Vorschlägen **Andere Rolle anlegen**). Für ein anderes Fach tippe auf **Später**. Ohne AMS legst du die Rolle unter **AMS** in das Fach **Externe Spule** (bei anderen Herstellern: **Spule am Drucker**).

<div class="qs-shots">
  <figure class="mob"><img src="../booklets/images/mob-start-spool.jpg" alt="Formular Neu: Rolle mit Farbe und Rollengewicht"><figcaption><span class="chip m">1</span> Rolle eintragen</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-slot.jpg" alt="Auswahl Rolle für AMS A, Fach 1"><figcaption><span class="chip m">2</span> Fach antippen, Rolle wählen</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-ams.jpg" alt="AMS mit der eingelegten Rolle"><figcaption><span class="chip m">3</span> Die Rolle steckt im Fach</figcaption></figure>
</div>

<!--{/section}-->

<!--{section .kap .qs #s4}-->

## 4. Dein erster Druck

Drucke wie immer, zum Beispiel aus Bambu Studio. Beim Start holt Layerholm die Druckdatei vom Drucker und **zieht das Filament von deiner Rolle ab**. Du musst nichts eintippen.

- **Sehen:** Unten auf **Drucker** zeigt die App den Fortschritt. Fertige Drucke stehen oben unter **Verlauf**, die neue Restmenge unter **Lager**.
- **Korrigieren:** Tippe im **Verlauf** auf den Druck. Bei **falsche Rolle? hier ändern** wählst du die Rolle oder änderst die Gramm. Mit **Entfernen** nimmst du eine Rolle heraus, die nicht benutzt wurde. Wähle das **Ergebnis** (z. B. *Gut* oder *Fehldruck*) und tippe auf **Speichern**.
- **Löschen:** **Löschen** entfernt den Druck. Lass den Haken **Beim Löschen das Filament auf die Rollen zurückbuchen** stehen, wenn die Menge zurück auf die Rolle soll.
- **Nicht gebucht:** Kam die Datei nicht an, steht der Druck unter **Druck erfassen**. Tippe auf **Datei holen** oder **Ohne Datei erfassen**.

<div class="qs-shots">
  <figure class="mob"><img src="../booklets/images/mob-start-print.jpg" alt="Laufender Druck auf der Seite Drucker"><figcaption><span class="chip m">1</span> Der Druck läuft</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-history.jpg" alt="Verlauf mit dem Druck zum Bewerten"><figcaption><span class="chip m">2</span> Fertig: im Verlauf bewerten</figcaption></figure>
  <figure class="mob"><img src="../booklets/images/mob-start-correct.jpg" alt="Druck korrigieren: Rolle und Gramm"><figcaption><span class="chip m">3</span> Rolle oder Gramm ändern</figcaption></figure>
</div>

<!--{div .tip}-->

**Und dann?**

- **Gäste:** Freunde wünschen sich Drucke. Wähle unter *Einstellungen › Drucken für andere* **Für Freunde und Bekannte**, dann öffne *Mehr › Gäste*. Dazu richtest du den Gast-Zugang ein, ein zweites kleines Programm (Heft „Installation und Einrichtung“, Kapitel 10).
- **Waage:** Rollen wiegen statt schätzen. *Mehr › Selten gebraucht › Waage selbst bauen*.
- **Meldungen:** aufs Handy, wenn ein Druck fertig ist. *Einstellungen › Benachrichtigungen & E-Mail*.
- **Sicherung:** eine Kopie auf ein zweites Gerät. *Einstellungen › Datensicherung & Export*.
- **Hilfe:** Knopf **?** oben rechts. Alle Hefte: *Mehr › Selten gebraucht › Handbuch & PDFs*.

<!--{/div}-->

<!--{.small}-->
Die Bilder zeigen Beispiele mit einem nachgestellten Bambu P1S. Dieser Ablauf ist noch nicht an einem echten P1S geprüft.

<!--{/section}-->
