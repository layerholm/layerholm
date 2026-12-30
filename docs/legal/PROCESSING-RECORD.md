# Vorlage: Verzeichnis der Verarbeitungstätigkeiten

Was hier steht: eine Vorlage, die zählt, welche personenbezogenen Daten Layerholm speichert. Was woanders steht: Schutzmaßnahmen in [SECURITY.md](../../SECURITY.md), Haftung in [DISCLAIMER.md](DISCLAIMER.md).

> **Keine Rechtsberatung. Prüfe es für deinen Fall.** Diese Vorlage zählt auf, welche personenbezogenen Daten Layerholm speichert.
> Ob du ein Verzeichnis führen musst, was hineingehört und welche Rechtsgrundlage gilt, hängt davon ab, wie du Layerholm einsetzt
> (privat, Verein, Gewerbe). Das klärst du selbst oder mit jemandem, der das darf. Die Autoren geben dazu keine Zusage.

Wer Layerholm betreibt, ist für die Daten seiner Gäste, Kunden und Nutzer selbst verantwortlich. Die Autoren betreiben keinen Server und
sehen keine dieser Daten. Kopiere diese Datei, fülle die Felder in spitzen Klammern (`<…>`) aus und lösche, was du nicht nutzt.

## 1. Angaben zum Betrieb

| Feld | Eintrag |
|---|---|
| Verantwortliche Stelle (Name, Anschrift, Kontakt) | `<ausfüllen>` |
| Ansprechperson für Datenschutz, falls vorhanden | `<ausfüllen>` |
| Zweck des Einsatzes (z. B. Verwaltung der Werkstatt, Drucke für Freunde, Kundenprojekte) | `<ausfüllen>` |
| Betrieben auf (Gerät, Standort, Zugriff von außen ja/nein) | `<ausfüllen>` |
| Wer hat Zugriff (Rollen in der App: Admin, Werkstatt, Nur ansehen; Gäste nur über den Gast-Zugang, ein eigenes Programm) | `<ausfüllen>` |
| Auftragsverarbeiter (z. B. Hoster, Telegram, ntfy, Cloud-KI), nur wenn du die Funktion eingeschaltet hast | `<ausfüllen>` |

## 2. Welche Daten die App speichert

Die Spalte „Frist“ nennt, was Layerholm selbst vorgibt. Trage in „Deine Rechtsgrundlage und Frist“ ein, was für dich gilt.

| Verarbeitung | Daten | Wo | Frist in Layerholm | Deine Rechtsgrundlage und Frist |
|---|---|---|---|---|
| Schattenkonto eines Gasts in der App | Name und Konto-Nummer (kein nutzbares Passwort, kein Zugang zur App); Zeit der letzten Anmeldung steht im Gast-Zugang | Datenbank der App | bis zum Löschen des Gasts; die App löscht Konto und Wünsche dann vollständig | `<ausfüllen>` |
| Druckwünsche | Wunsch, Notiz, Kontaktdaten (Telefon, Adresse, falls der Gast sie einträgt), hochgeladene Dateien und Fotos | Datenbank, Ordner der App | bis zum Löschen des Gasts; Projekte, Drucke und Kosten bleiben ohne Gastnamen im Feld „für wen“, ohne Wunschtext und Datei. Was du selbst in Notizen getippt hast, bleibt stehen | `<ausfüllen>` |
| Rückfragen und Nachrichten zu Wünschen | Text, Absender | Datenbank der App | wie Wünsche | `<ausfüllen>` |
| Projekte und Kosten | Projektdaten, Preise, Termine, ggf. Kundenbezug | Datenbank der App | nach deinen Aufbewahrungspflichten (z. B. Steuerrecht bei Rechnungen) | `<ausfüllen>` |
| Papierkorb der App (`trash`) | gelöschte Projekte samt Person und Notizen, Drucke und andere gelöschte Einträge mit ihrem Inhalt | Datenbank der App | 30 Tage (`KEEP_DAYS` in `lib/db/trash.js`), dann löscht die App den Eintrag; vorher kannst du ihn zurückholen oder unter Papierkorb endgültig entfernen. Löschst du einen Gast, räumt die App seine Spuren auch aus dem Papierkorb | `<ausfüllen>` |
| Kunden und Belege | Name, Ansprechpartner, Anschrift, E-Mail, Telefon, USt-IdNr., Leitweg-ID, Notiz, Rechnungen, Kaufbelege | Datenbank und Ordner der App | nach deinen Aufbewahrungspflichten | `<ausfüllen>` |
| Protokoll der App (`app_log`) | Zeit, Vorgang, Benutzername, gekürzte IP-Adresse bei Anmeldungen (letzte Stelle fehlt); bei jeder E-Mail, die du aus der App verschickst, die Empfängeradresse und die Namen der Anhänge; ersetzte und erledigte Notizzettel mit Text | Datenbank der App | 90 Tage | `<ausfüllen>` |
| Gast-Zugang: Konten und Einladungen | Name, Konto-Nummer, Prüfwert des Passworts, Zwei-Faktor-Geheimnis, Ersatzcode-Prüfwerte, Einladungsdaten | Datenbank des Gast-Zugangs (`gateway.db`) | abgelaufene Konten und Einladungen werden 30 Tage nach Ablauf gelöscht (einstellbar). Die Kontodauer zählt ab dem Einlösen der Einladung, nicht ab dem Einladen | `<ausfüllen>` |
| Gast-Zugang: Journal | Zeit, Vorgang, gekürzte IP-Adresse (IPv4 letzte Stelle 0, IPv6 auf /48), Konto-Nummer; keine Namen | Ausgabe des Gast-Zugangs (bei systemd das Journal des Rechners) | ohne eigene Frist; die Dauer bestimmt der Betreiber im Journal des Rechners. Nach einer Löschung bleiben die Zeilen dort stehen | `<ausfüllen>` |
| Gast-Zugang: Protokoll mit Adresse (`ip_log`) | Zeit, Vorgang, vollständige IP-Adresse, Konto | Datenbank des Gast-Zugangs | höchstens 7 Tage (einstellbar bis 7) | `<ausfüllen>` |
| Gast-Zugang: Zähler und Ereignisse | Zähler zum Tageskontingent (`quota`: Konto-Kennung, Wunsch-Kennung, Bytes), `invitation_duration` (Einladungs-Prüfwert), Ereignisse an die App mit Konto-, Wunsch- und Datei-Kennungen; keine Namen. Der Name in einem Ereignis „Konto gelöscht“ fällt mit der Quittung der App weg, spätestens nach 7 Tagen | Datenbank des Gast-Zugangs | Ereignisse 30 Tage nach der Quittung, Zähler bis zum Ende des Tages (das Aufräumen alle sechs Stunden entfernt sie danach) | `<ausfüllen>` |
| Gast-Zugang: Doppelschutz beim Absenden (`wish_requests`) | Konto-Kennung, Anfrage-Kennung, Nummer des angelegten Wunschs, Zeit; keine Namen und keine Wunschtexte | Datenbank des Gast-Zugangs | 1 Tag, danach löscht der Gast-Zugang die Zeile | `<ausfüllen>` |
| Gast-Zugang: Wünsche und Nachrichten | Wunschtexte, Antworten auf den Fragenkatalog, Nachrichten, Stand | Datenbank des Gast-Zugangs | abgeschlossene Wünsche mit Nachrichten werden nach der eingestellten Frist gelöscht (Vorgabe 30 Tage nach Abschluss, `delete_days`) | `<ausfüllen>` |
| Gast-Zugang: Dateien und Foto | 3MF- und STL-Dateien, Foto vom fertigen Druck (Ortsangaben entfernt) | Ordner des Gast-Zugangs | lose Uploads 24 Stunden, nicht abgeholte Dateien 7 Tage, sonst mit dem Wunsch | `<ausfüllen>` |
| Gast-Zugang: Termin und Abholung | Terminvorschlag, Hinweis, Status „abholbereit“ | Datenbank des Gast-Zugangs | wie der Wunsch | `<ausfüllen>` |
| Gast-Zugang: Impressum und Datenschutzerklärung | Texte, die du bei eingeschaltetem Schalter *Gäste sind auch Kunden* einträgst (*Einstellungen › Drucken für andere*); sie enthalten deine Betreiberdaten | Datenbank der App und des Gast-Zugangs | bis du den Schalter ausschaltest. Der Gast-Zugang löscht die Texte dann | `<ausfüllen>` |
| Gast-Zugang: Sitzungen | Sitzungsschlüssel (nur als Prüfwert), Zeit | Datenbank des Gast-Zugangs | 12 Stunden von außen, 7 Tage im Heimnetz | `<ausfüllen>` |
| Gast-Zugang: Ereigniswarteschlange | Ereignisse an die App (Wunsch neu, Nachricht, Konto gelöscht) mit Wunsch- und Konto-Nummern; ein Ereignis zu einem gelöschten Konto trug früher den Klarnamen | Datenbank des Gast-Zugangs | bis die App sie quittiert hat. Mit der Quittung entfernt der Gast-Zugang den Klarnamen aus dem Ereignis. Quittierte Ereignisse löscht er, sobald sie 30 Tage alt sind; geprüft wird bei der nächsten Quittung | `<ausfüllen>` |
| Löschprotokoll der App | Zeit, Zähler je Teil (App, Gast-Zugang), keine Namen | Datenbank der App | 1 Jahr | `<ausfüllen>` |
| Warteschlangen der App für den Gast-Zugang | Löschungen aus der Werkstatt, die der Gast-Zugang noch nicht bestätigt hat (`gateway_deletion`): Konto-Nummer, Art, Zeit, Zahl der Versuche, letzter Fehlertext, Zähler; Selbstlöschungen von Gästen über der Grenze von 3 je Stunde (`gateway_delete_pending`): Konto-Nummer, **Name des Kontos** (bis die App löscht), Zähler des Gast-Zugangs, Zeit; Zeiten der Selbstlöschungen der letzten Stunde (`gateway_delete_times`, nur Zeitpunkte); Sperren und Entsperren, die noch ausstehen (`gateway_block_pending`): Konto-Nummer, Zeit, Zahl der Versuche, letzter Fehlertext; Auskünfte, die noch fehlen (`gateway_inquiry_open`): Konto-Nummer, Zeit, Grund | Datenbank der App | bis der Gast-Zugang die Löschung bestätigt hat bzw. die App die Selbstlöschung ausgeführt hat; Sperren bis zum gelungenen Abholen, Auskünfte bis sie nachgeholt sind (die Zeile verschwindet jeweils danach) | `<ausfüllen>` |
| Zugriff der Rolle Werkstatt | Die Rolle Werkstatt sieht Wünsche samt Name des Gasts, Nachrichten und Fotos. Konten, Einladungen, Löschungen und Auskunft des Gast-Zugangs (*Gäste*) gehören nur Admins | Datenbank der App | solange der Benutzer die Rolle hat | `<ausfüllen>` |
| Stand vorher, Update-Stände und Rückweg-Kopien | vollständige Kopie der App-Datenbank vor einem Update und vor dem Umstieg auf die neuen Namen (`before-update-…db`, beides dieselbe Kopie), vor dem Zurückspielen einer Sicherung (`before-…db`) und vor einem Rückweg auf die alte Fassung (`before-rollback-…db`). Nach einem Rückweg heißen die Kopien wie früher `vorher-…db`; dazu Tabellen, die der Umstieg beiseitelegt (`…_aside_<Datum>`, Reste aus einer früheren Fassung, kein Gast-Konto) | Sicherungsordner und Datenbank der App | die letzten drei Stände „vorher“ ohne Zeitgrenze, nur nach Zahl begrenzt; Update-Stände höchstens zwei und spätestens nach 90 Tagen gelöscht, Rückweg-Kopien nach 90 Tagen gelöscht, ohne Zahlengrenze; beiseitegelegte Tabellen 90 Tage ab dem Beiseitelegen, dann löscht die App sie selbst (täglich und beim Start); sie können Gäste und Wünsche unter alten Namen enthalten, die Gast-Löschung erreicht sie nicht, nur diese Frist; alte `vor-beispieldaten-…db` aus früheren Fassungen löschst du unter Daten aufräumen; **Zusatz:** Die 90-Tage-Löschung läuft nur, solange die neue Fassung läuft. Nach einem Rückweg auf die vorige Fassung löscht niemand `vorher-update-…db` und `vorher-rueckweg-…db` selbst: Lösche sie nach 90 Tagen von Hand (Befehl in `INSTALLATION.md`, Meldung von `install.sh --rollback`); sie enthalten auch Daten von Gästen | `<ausfüllen>` |
| Benutzerkonten der App | Name, Prüfwert des Passworts, Zwei-Faktor-Geheimnis, API-Schlüssel, Rolle (Admin, Werkstatt, Nur ansehen); Gäste des Gast-Zugangs haben dort ein Schattenkonto (siehe oben) | Datenbank der App (`users`) | bis ein Admin das Konto löscht. An Notizzetteln, Druckersperren, Reparaturen, Auftragszetteln und Reset-Links, auch im Papierkorb, steht dann „gelöschtes Konto“ statt des Namens. Im Protokoll, auf Mahnungen und in Sicherungen bleibt er bis zu deren Ablauf | `<ausfüllen>` |
| Anmeldungen in der App (Sitzungen) | Konto, Sitzungsschlüssel (nur als Prüfwert), Beginn, letzte Nutzung, Kennung des Browsers (User-Agent, höchstens 200 Zeichen), Anmeldung mit zweitem Faktor ja/nein | Datenbank der App (`sessions`) | endet beim Abmelden, Passwortwechsel oder Löschen des Kontos; nach einem Jahr ohne Nutzung ungültig | `<ausfüllen>` |
| Ziele für Benachrichtigungen | Telegram-Chat und -Gruppe (Nummer und Gruppenname), ntfy-Server und Thema, E-Mail-Adresse für Hinweise, Adressen deiner Webhooks | Datenbank der App (`settings`, `webhooks`) | bis du den Eintrag entfernst; Sicherungen enthalten ihn bis zu ihrem Ablauf | `<ausfüllen>` |
| Aufträge der KI-Warteschlange | bei Bestell-Mails der ganze Mailtext (`ai_jobs.mail`), dazu Ergebnis und Stand des Auftrags. Nutzt du eine Cloud-KI, geht der Text an den Anbieter; persönliche Angaben in Bestellmails und Kaufbelegen entfernt die App vorher, außer du schaltest das beim Kaufbeleg ab; die Tabelle hieß früher `ki_jobs` | Datenbank der App | die letzten 40 Aufträge, ohne Zeitfrist; ältere fallen heraus | `<ausfüllen>` |
| Kopien der Einstellungsdateien | `/etc/default/layerholm.before-rename` und `.before-rollback` (Linux; Kopien älterer Fassungen heißen `.vor-umbenennung` und `.vor-rueckweg`): enthalten Zugangsdaten wie `SMB_PASSWORD` und Schlüsselpfade; `gateway.env.before-rollback` im Ordner des Gast-Zugangs, `smb.conf.before-…` ohne Geheimnis; Windows: `layerholm-service.xml.before-rollback` und `layerholm-gateway-service.xml.before-rollback` im Programmordner (nur Pfade und Ports, keine Personendaten; der Uninstaller löscht sie) | Rechner der Werkstatt (Dateirechte 0600, nur root) | bis zum Entfernen der Anlage (`install.sh --remove` löscht die Kopien beider Schreibweisen mit der Einstellungsdatei) oder bis du sie von Hand löschst | `<ausfüllen>` |
| Neuaufbau des Gast-Zugangs | Berichte mit Zahlen, kein Klartext der Gäste | Datenbank der App | Bericht wie Ereignisprotokoll | `<ausfüllen>` |
| Protokolle der Programme | App: Kontoname und gekürzte IP-Adresse (letzte Stelle fehlt) bei Anmeldungen (zusätzlich zu `app_log` im Journal oder `docker logs`); Gast-Zugang: Zeile je Vorgang ohne Namen | Journal des Rechners, Docker, Add-on-Protokoll, Windows-Protokolle | rollt nach Größe, nicht nach Zeit; Rotation stellst du selbst ein | `<ausfüllen>` |
| Gast-Zugang: Kapsel in der App | verschlüsselte Kopie der Konten (Name im Klartext); den Schlüssel `gateway-capsule.key` hat, wer die Sicherung des ganzen Rechners hat | Datenordner der App | wie das Konto im Gast-Zugang | `<ausfüllen>` |
| Verliehene Rollen (Funktion *Rollen verleihen*) | Name der Person, an die du verliehen hast, Datum, Rückgabetermin | Datenbank der App (`spools`) | bis du die Rolle als zurück buchst oder löschst; Sicherungen enthalten sie bis zu ihrem Ablauf | `<ausfüllen>` |
| Drucke für Personen und Unkostenbeiträge | Name der Person an Projekt und Druck („für wen“), Name, Betrag und Datum eines Unkostenbeitrags | Datenbank der App (`projects`, `prints`, `overhead_contributions`) | bis du den Eintrag löschst | `<ausfüllen>` |
| Fotos zu Rollen und Angeboten | Fotos, die du selbst hochlädst (Ort und Gerät der Aufnahme entfernt die App); auf Angebotsfotos können Personen oder Räume zu sehen sein | Datenbank der App (`spool_photos`, `quote_photos`) | bis du Foto, Rolle oder Projekt löschst; mit dem Projekt im Papierkorb 30 Tage | `<ausfüllen>` |
| Gast-Zugang: Bilder an Wünschen und Nachrichten | Fotos, die der Gast anhängt | Datenbank des Gast-Zugangs und der App | wie der Wunsch; nie abgeschickte Uploads 24 Stunden | `<ausfüllen>` |
| Links zum Zurücksetzen der Gast-Anmeldung | Prüfwert des Links, Zeit, Name des Admins, der ihn erstellt hat | Datenbank der App und des Gast-Zugangs | der Link gilt 24 Stunden; die Zeile bleibt bis zur eingestellten Frist des Gast-Zugangs bzw. bis zum Löschen des Gasts. Löschst du das Konto des Admins, steht in der App „gelöschtes Konto“. Der Gast-Zugang behält den Namen, bis er die Zeile aufräumt | `<ausfüllen>` |
| Drucker sperren | Grund und Name der Person, die gesperrt hat, Zeit | Datenbank der App (`printers`) | bis du die Sperre aufhebst. Löschst du das Konto, steht dort „gelöschtes Konto“ | `<ausfüllen>` |
| Auftragszettel (Funktion, ab Werk aus) | Abhak-Schritte mit Zeit und Name der Person, die abgehakt hat; Versanddienst, Sendungsnummer und Versanddatum je Projekt | Datenbank der App (`project_slips`, `slip_steps`) | mit dem Projekt; im Papierkorb 30 Tage. Löschst du das Konto, steht an den Schritten „gelöschtes Konto“ | `<ausfüllen>` |
| Notizzettel je Drucker | Text, Datum und Name | Datenbank der App | bis du einen neuen Zettel schreibst oder den Drucker löschst; ein abgehakter Zettel bleibt gespeichert, die App zeigt ihn nicht mehr. Löschst du das Konto, steht am Zettel „gelöschtes Konto“ | `<ausfüllen>` |
| Reparaturen | Titel, Beschreibung, Verlauf, Name des Kontos (nach dem Löschen des Kontos „gelöschtes Konto“) | Datenbank der App (`repairs`, `repair_log`) | bis du den Fall löschst | `<ausfüllen>` |
| Freie Texte | Was du selbst eintippst, zum Beispiel Notizen an Rollen, Druckern und Teilen oder Einträge auf dem Einkaufszettel. Darin können Namen stehen | Datenbank der App | bis du den Eintrag änderst oder löschst. Die Namenssuche unter *Einstellungen › Drucken für andere* findet sie | `<ausfüllen>` |
| Fertige Teile | Produkte, Bestand, freie Notizen an Buchungen | Datenbank der App (`products`, `product_moves`) | bis du sie löschst | `<ausfüllen>` |
| Bilder für eine Fehlermeldung | Fotos oder Bildschirmfotos, die du auswählst; die App zeichnet sie neu (Ort und Gerät der Aufnahme fallen weg) | nur im Browser, die App speichert und sendet sie nicht | bis du das Fenster schließt | `<ausfüllen>` |
| Strompreis aus Home Assistant (nur wenn gewählt) | Preis je kWh mit Zeitraum | Datenbank der App (`power_price_log`) | wie die Datenbank | `<ausfüllen>` |
| Waage und Chip-Leser | Messwerte (Gewicht, Zeit), Zuordnung zur Rolle; Geräteschlüssel | Datenbank der App | nach deiner Wahl; der Schlüssel steht im Klartext in den Einstellungen | `<ausfüllen>` |
| Belegarchiv (Funktion, ab Werk aus) | Rechnungen, Stornos, Gutschriften und Mahnungen als Datei; Kunden, Projekte mit Kunde und Rechnungsausgangsbuch als CSV | Freigabe oder Ordner, den du wählst | Belege überschreibt die App nie; von den Kundendaten behält sie so viele Stände, wie du einstellst (Vorgabe 8) | `<ausfüllen>` |
| Kamera und Zeitraffer | Livebild (wird nicht gespeichert), Zeitraffer-Videos, Foto vom Druckergebnis; Personen und Räume können im Bild sein | Datenordner der App (`timelapse`, `photos`) | Zeitraffer 30 Tage (einstellbar); Ergebnisfotos bis zum Löschen des Drucks | `<ausfüllen>` |
| Druckarchiv | Kopien gedruckter Dateien; Dateinamen und Inhalt können Namen enthalten | Datenordner der App (`archive`) | bis zur eingestellten Obergrenze (Vorgabe 2000 MB, 0 = ohne Grenze), dann fallen die ältesten weg | `<ausfüllen>` |
| KI-Assistent-Schnittstelle (MCP, ab Werk aus) | Ein Assistent mit API-Schlüssel liest aus dem Heimnetz Bestand, Drucker, Warteschlange, letzte Drucke und Einkaufszettel. Schickt er die Daten an seinen Anbieter, liegt das an ihm | Antwort an den Assistenten, keine eigene Ablage | keine | `<ausfüllen>` |
| Sicherungen | Kopien der Datenbank und der Dateien, also alle oben genannten Daten | Sicherungsordner, NAS, ggf. Home-Assistant-Kopie | Vorgabe 7 tägliche, 4 wöchentliche und 12 monatliche Stände, also rund 13 Monate, dazu NAS-Kopie; alte Sicherungen enthalten gelöschte Gäste bis zu ihrem Ablauf, die Löschliste löscht sie nach dem Zurückspielen erneut. Im Home-Assistant-Add-on steckt die ganze Add-on-Sicherung samt Abbild | `<ausfüllen>` |
| Löschliste | Nummer des gelöschten Gasts und ein gesalzener Prüfwert seines Namens (kein Klarname). Wer die Liste und einen Namen kennt, kann prüfen, ob dieser Name darauf steht | Datei neben der Datenbank der App (`delete-list.json`), dazu die Nebendateien `delete-list.before.json` (vorige Fassung), `delete-list.log` (jede Löschung als eigene Zeile) und bei einem Schaden `delete-list.broken-<Zeit>.json`; sie enthalten dieselben Prüfwerte wie die Hauptdatei, auch in Sicherungen und Umzugspaketen | bleibt dauerhaft, damit ein Zurückspielen den Gast wieder löscht | `<ausfüllen>` |

### Verbindungen nach außen und Empfänger

Jede Verbindung zeigt dem Empfänger die Adresse deines Anschlusses. Ab Werk ist nur die Suche nach neuen Versionen an.

| Empfänger | Was hingeht | Wann |
|---|---|---|
| GitHub (`api.github.com`) | Abfrage nach der neuesten Version | ab Werk an, abschaltbar; nach dem Einrichtungsassistenten, spätestens nach 24 Stunden |
| Bambu Lab (`e.bambulab.com`) | Abruf der Meldungstexte | sobald ein Bambu-Drucker angelegt ist |
| SpoolmanDB (`donkie.github.io`) | Abruf der Filament-Liste | sobald du Rollen anlegst oder darin suchst, danach etwa wöchentlich |
| TigerTag (`raw.githubusercontent.com`) | Abruf der Listen für Spulen-Chips | wenn du Spulen-Chips liest |
| ClamAV | DNS-Abfrage nach der neuesten Signatur, Download der Signaturen | Linux und Proxmox: regelmäßig, sobald der Gast-Zugang an ist oder du `clamav-freshclam` selbst startest. Docker und Add-on: bei eingeschalteten Druckwünschen |
| Shops | Abruf der Artikelseite | sobald ein Eintrag im Einkaufszettel einen Shop-Link hat: von selbst im Hintergrund (ab Werk höchstens alle 6 Stunden, abschaltbar) |
| Websuche (DuckDuckGo) | Name des Artikels bzw. Suchbegriff | wenn du zu einem Eintrag nach weiteren Shops suchst |
| Telegram, ntfy, dein Mailserver, deine Webhook-Ziele | Meldungstext mit Druck-, Projekt- und Wunschtiteln. Personennamen stehen nur darin, wenn sie in diesen Titeln stehen (Mahn- und Verleih-Meldungen kommen ohne Namen). Bei E-Mails Empfänger und Anhänge | wenn du die Benachrichtigung oder den Versand einrichtest |
| Home Assistant (dein eigener Server) | Abfrage der Zustände mit dem Zugang, den du eingetragen hast. Sensoren am Drucker speichert die App nicht, nur deine Auswahl. Mit der Funktion *Home Assistant* sendet die App außerdem Werte an deinen Broker oder Home Assistant: Lager, Fächer mit Rollen, Druckerstand mit Dateinamen, fällige Wartung und den Stand der Sicherungen. Ein Name steht nur darin, wenn er in einem Drucker-, Einheiten-, Datei- oder Aufgabennamen vorkommt | nur mit eingeschalteter Funktion bzw. gewähltem Strompreis-Sensor |
| Shelly Cloud | Zugangsschlüssel und Abfrage des Stromverlaufs deiner Steckdosen | nur wenn du alte Stromdaten übernimmst |
| Cloud-KI (Anbieter deiner Wahl) | Text von Bestellmails und Kaufbelegen (persönliche Angaben entfernt die App vorher, außer du schaltest das beim Kaufbeleg ab). Das Foto eines Spulen-Etiketts, darin schwärzt die App nichts. Bei der Preisprüfung der Text der öffentlichen Shop-Seite. Bei freien Telegram-Fragen deine Frage, Bestand, Lagerorte, Drucker, Einkaufszettel mit Preisen und die Ausgaben des laufenden Monats | wenn du sie einrichtest |
| GitHub (`github.com`) | Abruf von Paket, Versionsangaben und Signatur | Update auf Klick (Linux und Proxmox, ab Werk aus) und Proxmox-Skript ohne beigelegtes Paket |
| Paketquellen (Debian, NodeSource, Alpine, Docker-Abbilder, Proxmox-Vorlagen, winget, acme.sh) | Abruf der Pakete | beim Installieren, Aktualisieren oder Zertifikat holen |
| Let’s Encrypt und dein DNS-Anbieter | Name deiner Adresse, an den Anbieter dein Zugangsschlüssel | nur mit `https-setup.sh`, auch bei jeder Erneuerung |
| Links, die du antippst | was im Link steht: Fehlercode (Bambu-Wiki und e.bambulab.com), Name einer Wartungsaufgabe (DuckDuckGo), Sendungsnummer (Paketdienst), Suchwort (MakerWorld), Einladungs- oder Zurücksetz-Link (WhatsApp) | beim Antippen, aus deinem Browser |

Mit *Bambu nach neuer IP wiederfinden* (ab Werk aus) sucht die App im Heimnetz nach der neuen Adresse eines eingerichteten Druckers. Sie liest die Suchpakete der Geräte und prüft das Zertifikat der gefundenen Adresse. Beim Prüfen schickt sie keinen Zugangscode. Ohne gemerktes Zertifikat fragt sie dich, bevor sie die Adresse übernimmt.

## 3. Schutzmaßnahmen

Trage ein, was bei dir gilt. Vorschläge aus der App: Rollen und Konten, Zugriff von außen nur mit HTTPS, Virenprüfung der Uploads im Gast-Zugang,
verschlüsselte Sicherungen (Passwort), Gast-Zugang getrennt von der App. Mehr in [SECURITY.md](../../SECURITY.md).

| Maßnahme | Bei mir |
|---|---|
| Zugriff von außen (VPN, Reverse-Proxy mit HTTPS) | `<ausfüllen>` |
| Sicherungen verschlüsselt (ja/nein), Aufbewahrungsort | `<ausfüllen>` |
| Wer kennt Passwort und Wiederherstellungscode | `<ausfüllen>` |
| Hinweis an Gäste (Datenschutztext der App und Gast-Zugang) angepasst | `<ausfüllen>` |
| Weitere Maßnahmen | `<ausfüllen>` |

## 4. Rechte der Betroffenen

Layerholm bietet für Gäste eine Auskunft und das Löschen des eigenen Kontos, für Kunden eine Auskunft und das Anonymisieren in der Kundenkarte. Wie du Anfragen bearbeitest und welche Fristen du dir
setzt, trägst du hier ein: `<ausfüllen>`.

Zugriff: Admins sehen alles; der Gast-Zugang sieht keine App-Daten, die App sieht den Gast-Zugang nur über die signierte Schnittstelle. Auskunft und Löschung eines Gasts laufen über beide Teile (*Gäste*).

Stand der Vorlage: 29.12.2026 (angeglichen an Auftragszettel, Notizzettel, Bilder für Fehlermeldungen, Home-Assistant-Sensoren und Strompreis, Bambu-Suche, Belegarchiv, Kamera und Zeitraffer, Druckarchiv, KI-Zugang, Cloud-KI, Meldungen, verliehene Rollen, Namen an Drucken und Beiträgen, Fotos zu Rollen und Angeboten, Bilder von Gästen, Zurücksetz-Links, Drucker-Sperren, Anmeldungen, Kundenfelder, Benachrichtigungsziele und Verbindungen nach außen). Prüfe sie, wenn du eine Funktion ein- oder ausschaltest.
