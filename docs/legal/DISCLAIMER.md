# Wichtige Hinweise zu Haftung, Sicherheit und Gebrauch

Was hier steht: Hinweise zu Haftung, Sicherheit und Gebrauch. Was woanders steht: die Lizenz in [LICENSE](../../LICENSE) und [NOTICE](../../NOTICE), fremde Inhalte in [THIRD-PARTY.md](THIRD-PARTY.md) und [LICENSES.md](LICENSES.md), Meldewege für Sicherheitslücken in [SECURITY.md](../../SECURITY.md).

Das ist ein Hinweis, keine Lizenzbedingung. Verbindlich für die Nutzung sind allein die Dateien [LICENSE](../../LICENSE) und [NOTICE](../../NOTICE). Nichts hier
ändert sie oder schränkt zwingende gesetzliche Rechte ein.

## Was Layerholm ist

Die Autoren betreiben Layerholm als privates Hobbyprojekt. Sie stellen es unentgeltlich bereit, ohne Gewähr,
ohne Support-Zusage und ohne Verkaufsabsicht. Die Nutzung ist nicht beschränkt (Lizenz: AGPL-3.0). Es gibt keine Spendenaufrufe, keine Werbung und keinen bezahlten Dienst.
Der Code ist mit Hilfe von KI (Claude von Anthropic) entstanden und mit automatischen Tests und Prüfläufen geprüft. Fehler sind
trotzdem möglich. Die Prüfungen stehen in [CHECK-CHANGELOG.md](../CHECK-CHANGELOG.md).

## Privat bereitgestellt, gewerbliche Nutzung auf eigenes Risiko

Layerholm wird privat und ohne Geschäftstätigkeit bereitgestellt: kostenlos, ohne Spenden, ohne Werbung, ohne bezahlten Support, ohne
Datenerhebung. Wer Layerholm gewerblich nutzt, etwa für Verkäufe, tut das auf eigenes Risiko. Für Rechnungen, Steuern, Datenschutz und die
verkauften Teile ist allein der Betreiber verantwortlich. Das ist eine Erklärung der Autoren, keine Rechtsberatung und keine Zusage, dass
damit jede Haftung ausgeschlossen ist; was für dich gilt, prüfst du selbst.

## Gast-Zugang: Wer ihn betreibt, ist verantwortlich

Wer den Gast-Zugang aus diesem Paket betreibt (ein eigenes Programm), ist selbst dafür verantwortlich, nicht der Autor. Der Autor betreibt keinen Gast-Zugang, hat keinen Zugriff auf deinen und
sieht keine Daten deiner Gäste. Du bist verantwortlich für:

- die Daten deiner Gäste (Namen, Wünsche, Nachrichten, Dateien, Fotos, Internetadressen) und ihre Löschung,
- Impressum und Datenschutzerklärung, wenn Gäste auch Kunden sind (Schalter *Gäste sind auch Kunden* unter *Einstellungen › Drucken für andere*). Die Beispieltexte in der App sind
  keine Rechtsberatung. Lass sie prüfen, bevor du sie nutzt,
- den Zugang von außen: Reverse-Proxy, DynDNS-Dienst und Zertifikat laufen bei dir oder deinen Anbietern. Diese Dienste sehen Daten, zum Beispiel
  Internetadressen. Du entscheidest, was sie protokollieren,
- die Aufbewahrung in Sicherungen und die Hinweise an deine Gäste.

Der Datenschutzhinweis des Gast-Zugangs ist eine Vorlage. Stimmt er für deinen Betrieb nicht, passt du ihn an.

## 3D-Drucker und Steckdosen

Ein 3D-Drucker ist ein Heißgerät. Er kann sich überhitzen, ein Filament kann Feuer fangen, ein fehlgeleiteter Druckkopf kann
den Drucker beschädigen.

- **Lass einen Drucker nie unbeaufsichtigt laufen**, auch nicht mit Layerholm. Bring einen Rauchmelder im Druckraum an.
- Die steuernden Funktionen sind **ab Werk ausgeschaltet**: Live-Steuerung (Pause, Abbrechen, Heizen), Datei senden und starten
  (Bambu und Klipper/OctoPrint/PrusaLink), AMS-Fach einstellen, Notfall-Knopf und Rauchmelder-Anbindung. Du schaltest sie
  unter *Einstellungen › Funktionen* ein. Die App fragt dabei nach und zeigt eine Warnung.
- Jeder Befehl an einen Drucker braucht deine ausdrückliche Bestätigung (auch der Server prüft sie) und steht im Protokoll
  (*Mehr › Status & Updates › Protokoll*), auch abgelehnte. Die App schickt keine Druckerbefehle von sich aus. Steckdosen schaltet sie,
  wenn du selbst schaltest (in der App oder mit dem Knopf in Telegram) und im Rahmen der Funktionen, die du eingeschaltet hast (Trockner,
  Leerlauf-Abschaltung, Notfall-Knopf, Rauchmelder-Anbindung). Die Leerlauf-Abschaltung ist ab Werk aus.
- Die App hält Grenzen ein (Düse höchstens 320 °C, Bett höchstens 120 °C). Das sind Obergrenzen der App und **kein Ersatz für die
  Schutzfunktionen der Drucker-Firmware**. Layerholm umgeht diese Schutzfunktionen nicht.
- Ist der Drucker nicht verbunden, geht kein Befehl hinaus. Die App stellt Befehle nicht zurück und schickt sie später nach.
- Die Steckdosen-Funktionen (Strom messen, Trockner, Leerlauf-Abschaltung, Notfall-Knopf, Rauchmelder) können ausfallen. Sie ersetzen **keinen
  Rauchmelder, keine Sicherung und keinen Brandschutz**.
- Prüfe vor jedem Start, dass das Druckbett frei ist und das Material passt.

## Rechnungen, Kunden, Steuern

- Layerholm ist **kein zertifiziertes Buchhaltungsprogramm** und keine Steuer- oder Rechtsberatung.
- Ob und wie du Rechnungen stellen musst (Kleinunternehmerregelung, § 14 UStG, E-Rechnungspflicht, GoBD, Aufbewahrung),
  liegt bei dir. Prüfe Belege, Steuersätze und Fristen selbst oder mit deiner Steuerberatung.
- Zahlen zu Kosten, Restmengen, Wartung und Preisen sind Schätzungen.
- Rechnungen, Kundendaten und Belege bleiben auf deinem Server. Es gibt eine Exportfunktion (Excel/CSV-ZIP) und eine
  Sicherung. Mach regelmäßig eine Kopie an einem zweiten Ort und prüfe sie.

## Datenschutz

- Alles läuft in deinem Netz. Layerholm schickt keine Nutzungsdaten an die Autoren.
- Eine neue Installation baut von selbst nur eine Verbindung nach außen auf: die Suche nach neuen Versionen bei GitHub (ab Werk an, abschaltbar;
  sie beginnt nach dem Einrichtungsassistenten, spätestens nach 24 Stunden; GitHub sieht die Adresse deines Servers und dass Layerholm fragt).
  Alles andere entsteht erst, wenn du eine Funktion nutzt: Druckermeldungen von Bambu (sobald du einen Bambu-Drucker angelegt hast), Filament-Datenbank
  (sobald du Rollen anlegst oder darin suchst), Preisprüfung bei Shops (von selbst, sobald ein Eintrag einen Shop-Link hat, abschaltbar; weitere Shops sucht sie auf Klick über DuckDuckGo), Spulen-Tag-Datenbank (TigerTag), Virensignaturen von ClamAV,
  Benachrichtigungen (ntfy, Telegram, E-Mail, Webhooks), Shelly Cloud, optional eine KI-Schnittstelle. „Fehler melden“ sendet nichts: Die App zeigt dir einen Text mit
  Version, System und Druckermodellen, den du selbst in ein Issue auf GitHub einfügst oder per E-Mail sendest. Issues sind öffentlich.
- Wenn du Gäste, Freunde oder Kunden Konten anlegen lässt, bist du für deren Daten selbst verantwortlich. Das gilt auch für den optionalen
  Gast-Zugang (siehe [README](../../README.md)); er ist ab Werk aus. Eine Vorlage für das Verzeichnis der Verarbeitungstätigkeiten (keine
  Rechtsberatung) liegt in [PROCESSING-RECORD.md](PROCESSING-RECORD.md). Alte Sicherungen enthalten gelöschte Gäste bis zum
  Ablauf ihrer Aufbewahrung.
- Gespeicherte Zugangsdaten (Drucker-Zugangscodes, Tokens, Passwörter) gehen nicht an den Browser. Ausnahmen für Admins: Den Schlüssel der Waage
  zeigt die App an, neue API-Schlüssel, Webhook-Geheimnisse und den Wiederherstellungscode der Sicherungen nur einmal.
- **Hänge in Fehlermeldungen keine Passwörter, Codes oder Adressen an.** Die Diagnose-Aufzeichnung macht
  Seriennummern, Zugangscodes und Adressen unkenntlich. Schau die Datei trotzdem vor dem Hochladen an.

## Sicherheitsfixes

Fehler und Sicherheitslücken werden nach bestem Wissen und ohne Frist behoben, in der Regel nur für die jeweils neueste Version.
Es gibt keine Zusage, wie lange oder wie schnell. Updates spielst du selbst ein.
Sicherheitslücken meldest du vertraulich (siehe [SECURITY.md](../../SECURITY.md)).

## Gesetzlich zwingende Haftung

Soweit Gesetze die Haftung nicht ausschließen lassen (zum Beispiel für Schäden an Leben, Körper und Gesundheit oder nach dem
zwingenden Produkthaftungsrecht), bleibt sie unberührt. Für Software gilt seit dem 09.12.2026 das neue Produkthaftungsrecht, das die
Richtlinie (EU) 2024/2853 umsetzt; für früher in Verkehr gebrachte Stände gilt das bisherige. Dieser Hinweis ersetzt keine solche Regelung.

## Marken und fremde Inhalte

Siehe [THIRD-PARTY.md](THIRD-PARTY.md) und [LICENSES.md](LICENSES.md).
