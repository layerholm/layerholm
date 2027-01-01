# Layerholm-Waage zum Selbstbauen

Was hier steht: was die Waage kann, was du brauchst und wie sie mit Layerholm spricht. Was woanders steht: Zusammenbau und Prüfwerte in [BUILD.md](BUILD.md), die Bedienung im [Handbuch](https://github.com/layerholm/layerholm/blob/main/docs/handbook.md).

Eine selbstgebaute Waage für Filamentrollen bis 1 kg. Du legst die Rolle auf, die Waage liest den NFC-Chip, wiegt und schickt beides an Layerholm. Die App zieht das Leergewicht der Spule ab und schickt Rolle, Rest in Gramm und Prozent zurück. Beides erscheint auf dem Display.

**Stand:** Die Waage läuft beim Entwickler. Die Nachbau-Fassung mit dem geschraubten Abdeckring ist noch nicht gedruckt und nicht an einem echten Gerät geprüft. Die Prüfwerte in der Bauanleitung stammen aus dem CAD-Modell.

## Was sie kann

- Gewicht live anzeigen, Null stellen und mit einem bekannten Gewicht kalibrieren
- Rolle am NFC-Chip erkennen und die Messung an Layerholm schicken
- Rolle ohne Chip am Display wählen, Leerspule wählen und die Messung an der Waage buchen (nötig: *Einstellungen › Waage › Erweiterte Waage (Stufe 2)*, das stellt ein Admin ein)
- Unbekannten Chip oder Deckel der am Display gewählten Rolle zuordnen (nötig: „Erweiterte Waage (Stufe 2)“)
- Bei „Mit Waage wiegen“ in der App das Gewicht auch ohne Chip schicken (ab Firmware 2.8)
- Rest, Prozent und Rollenfarbe anzeigen, RGB-LED in der Rollenfarbe
- Leere NTAG215-Aufkleber mit dem Link der Rolle beschreiben (nötig: „Erweiterte Waage (Stufe 2)“)
- Helligkeit, Abdunkeln und Neustart am Touchscreen

## Blättern

Ab Firmware 2.5 blättert die Waage durch alle Rollen (`next` in der Antwort von `POST /api/scale/recent`). Die Firmware kompiliert und ist gegen die App getestet (`firmware/test-paging.mjs`, Start: `node scale/firmware/test-paging.mjs`). Mit Firmware 2.6 reagierten an der Waage des Entwicklers die Pfeile (72 × 30 px) beim Drücken und zeigten „Lade ...“, Rollennamen standen auf zwei Zeilen.

## Mit Waage wiegen, auch ohne Chip

Ab Firmware 2.8 kommt das Gewicht auch ohne Chip in der App an. Starte in der App „Mit Waage wiegen“ und leg die Rolle auf. Liegt eine Rolle ruhig auf der Waage, fragt die Waage alle 2,5 Sekunden bei der App nach, ob ein Auftrag wartet (`POST /api/scale/pending`, Feld `rest` mit einer Auftragsnummer). Wartet die App, schickt die Waage das Gewicht einmal, auch ohne Chip. Auf dem Display steht dann „In der App bestätigen“. Gebucht ist erst, wenn du in der App bestätigst.

Startest du den Auftrag erst, nachdem die Rolle schon gemessen wurde, schickt die Waage sie für diesen Auftrag noch einmal. Nimmst du die Rolle ab und legst sie wieder auf, kommt eine neue Messung. Ohne Auftrag schickt die Waage ohne Chip nichts, du wählst die Rolle wie bisher am Display. Eine ältere App kennt das Feld `rest` nicht, dann verhält sich die Waage wie Firmware 2.7.

Die Sendeentscheidung steht in `scale_logic.h`. Der Test `firmware/test-send-decision.mjs` prüft sie mit allen Fällen und dazu mit absichtlich kaputten Fassungen, die rot werden müssen (Start: `node scale/firmware/test-send-decision.mjs`). An der Waage des Entwicklers läuft das Wiegen ohne Chip.

## Chip oder Deckel zuordnen

Mit „Erweiterte Waage (Stufe 2)“ schickt die Waage bei gewählter Rolle `spool_id` zusammen mit `uid` und `url` des aufliegenden Chips. Gehört der Chip (oder der Deckel mit dem Link `…/R/<Nummer>`) noch zu keiner Rolle, ordnet die App ihn der gewählten Rolle zu und antwortet mit `assigned: true`, `line2` zeigt „Chip zugeordnet“ oder „Deckel 3 zugeordnet“. Für Deckel gelten die Prüfungen von „Deckel zuordnen“ in der App: Nummer erzeugt, hitzefest bei ASA und Co., Rolle ohne anderen Deckel. Gehört der Chip schon einer anderen Rolle, hängt die App nichts um, und `line2` zeigt „Chip gehört zu …“ (bei Deckeln „Deckel gehört zu …“). Die Firmware sendet `spool_id`, `uid` und `url` schon seit 2.2, hier ändert sich nichts.

## Inhalt

| Ordner oder Datei | Inhalt |
|---|---|
| [`BUILD.md`](BUILD.md) | Kauflinks, Stück-, Schrauben- und Werkzeugliste, elf Schritte, Prüfwerte |
| [`soldering-plan.pdf`](soldering-plan.pdf) | Verdrahtung von Display, HX711 und NFC-Leser |
| [`firmware/`](firmware/) | ESPHome-Konfiguration `layerholm-scale.yaml` (Version 2.8), `scale_logic.h`, `secrets.example.yaml` und die Tests `test-paging.mjs` und `test-send-decision.mjs` |
| [`printed-parts/`](printed-parts/) | Korpus, Blende, Teller und Abdeckring als 3MF (druckfertig) und STL (Einbaulage) |
| [`images/`](images/) | Renderbilder der Teile |

Ein kurzes Kapitel dazu steht im Handbuch („Waage selbst bauen“).

## Firmware in Kürze

1. ESPHome 2026.11.3 oder neuer installieren (ältere Fassungen haben Sicherheitslücken in der Einrichtungsseite).
2. In Layerholm unter *Einstellungen › Funktionen* die Waage einschalten.
3. `firmware/secrets.example.yaml` als `secrets.yaml` kopieren und ausfüllen, mit dem Geräteschlüssel aus *Einstellungen › Waage*. Bei `app_url` steht die Adresse deiner App plus `/api/scale`. Diese Datei gehört nicht ins Git.
4. Einmal per USB flashen: `esphome run layerholm-scale.yaml`.

Die Secrets heißen `wifi_ssid`, `wifi_password`, `fallback_ap_password`, `ota_password`, `app_url` und `scale_key` (Vorlage: `firmware/secrets.example.yaml`). Die Firmware 2.8 ist am 22.12.2026 mit ESPHome 2026.11.3 fehlerfrei gebaut (Platzhalter statt Zugangsdaten). An der Waage des Entwicklers wiegt sie Rollen ohne Chip. Wiegen mit Chip ist mit 2.8 noch nicht geprüft. Die Fassung 2.7 lief am 14.12.2026 an der echten Waage: Wiegen und Buchung in der App geprüft.

Der Gerätename in der YAML ist `layerholm-scale`. Die Waage hat kein `api:` und taucht in Home Assistant nicht auf.

## Netzteil und Schrauben

- USB-A-Ladegerät mit Kabel von A auf C, gerader Stecker. Ein C-auf-C-Kabel kann das Display dunkel lassen.
- Schraubenköpfe von unten höchstens 2,5 mm hoch: Linsenkopf ISO 7380 passt, Zylinderkopf DIN 912 nicht.

## Lizenz und Haftung

Es gilt die Lizenz des Projekts (siehe `LICENSE` im Hauptordner). Du baust und betreibst die Waage auf eigene Verantwortung.
