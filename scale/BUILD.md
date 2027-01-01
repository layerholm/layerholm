# Waage H2 „Rund“: Nachbau

Was hier steht: der Nachbau der Waage Schritt für Schritt. Was woanders steht: Überblick und Schnittstelle in [README.md](README.md), die Firmware in `firmware/`.

> Ungeprüft: Nachgebaut hat die Waage bisher nur der Entwickler. Die Fassung mit dem geschraubten Abdeckring ist noch nicht gedruckt. Die Prüfwerte unten stammen aus dem CAD-Modell, nicht von einem fertigen Aufbau.

Stand 10.12.2026, eigener Entwurf. Die Waage ist für Filamentrollen bis 1 kg gebaut. Alle Druckdateien für einen Nachbau liegen in `printed-parts/`.

Gegenüber dem ersten Aufbau ist neu: Ein Abdeckring schließt die Ecken vorn neben dem Teller. Er wird von unten mit zwei Schrauben gehalten. Dafür hat der Korpus zwei zusätzliche Löcher im Boden. Ein älterer Korpus ohne diese Löcher passt also nicht zu diesem Ring.

Das Modell wurde am 10.12.2026 in Fusion gebaut und geprüft. Es gibt keine Überschneidungen. Die Abstände stehen unten unter „Prüfwerte“.

## Druckteile

| Teil | Datei | Lage auf dem Bett | Einstellungen |
|---|---|---|---|
| Korpus | `Waage-H2-Korpus.3mf` | diagonal (45°), so lassen | 0,2 mm, 3 Wände, 15 % Füllung, ohne Stützen. Zeigt der Slicer an der Kante zur Blende Überhänge: Baumstützen nur auf der Druckplatte. |
| Displayblende | `Waage-H2-Blende.3mf` | flach, Sichtseite unten, Beine oben | 0,2 mm, 3 Wände, 20 % Füllung, keine Stützen |
| Teller | `Waage-H2-Teller.3mf` | umgedreht, Oberseite mit NFC-Zeichen unten | 4 Wände, 5 Boden-/Deckschichten, 40 % Gyroid, keine Stützen. PLA+ oder PETG. |
| Abdeckring | `Waage-H2-Abdeckring.3mf` | umgedreht, Sichtseite unten, Säulen stehen nach oben | 0,2 mm, 3 Wände, 20 % Füllung, keine Stützen. 200 × 200 × 44 mm. |

Die STL-Dateien liegen ebenfalls in `printed-parts/`, und zwar in Einbaulage, zum Beispiel für eigene Änderungen.

Im Ordner `printed-parts/` heißen die Dateien `scale-h2-body.3mf`, `scale-h2-bezel.3mf`, `scale-h2-plate.3mf` und `scale-h2-cover-ring.3mf`, die STL-Dateien `scale-h2-round-….stl`. Lädst du sie in der App unter *Mehr › Waage selbst bauen* herunter, heißen sie wie in der Tabelle.

## Elektronik

So wurden die Teile im November 2026 gekauft. Alle Links führen zu Amazon.de, Preise und Verfügbarkeit können sich ändern.

| Teil | Kaufbeispiel | Menge |
|---|---|---|
| ESP32-Touch-Display 2,8″, Elegoo E32R28T (ESP32-WROOM-32E, ILI9341, 240 × 320, USB-C). Die zwei 4-poligen 1,25-mm-Kabel für die SPI- und die Erweiterungsbuchse liegen bei. | [ELEGOO ESP-32 2,8 Zoll Touch-LCD](https://www.amazon.de/dp/B0FHZW8MTC) | 1 |
| Wägezelle 10 kg (Balken, 4 Drähte) mit HX711-Verstärker als Set | [Binghe HX711 + 10-kg-Wägezelle](https://www.amazon.de/dp/B0DJX7T1WC) | 1 Set |
| PN532 NFC-Modul V3 | [2 Stück PN532 NFC RFID Modul V3](https://www.amazon.de/dp/B0FB95HMMC) (eins wird verbaut, eins ist Ersatz) | 1 |
| NTAG215-Aufkleber 25 mm, einer je Rolle | [Eltichorix 100 Stück NTAG215 25 mm](https://www.amazon.de/dp/B0HCQKMVMG) | nach Bedarf |
| Dupont-Kabel 20 cm, für den Probeaufbau und als Litzenvorrat | [ELEGOO Jumper Wire 3er-Set](https://www.amazon.de/dp/B01EV70C78) | 1 Set |
| Litze 0,14 mm² (26 AWG) in mehreren Farben, Schrumpfschlauch 2–3 mm | aus dem Bestand | etwas |
| USB-Netzteil 5 V / 2 A mit USB-A-auf-C-Kabel. Das Kabel braucht einen **normalen geraden Stecker**, Knickschutz höchstens ca. 15 × 9 mm. Ein reines USB-C-Ladegerät mit C-auf-C-Kabel kann dunkel bleiben. | vorhandenes Ladegerät | 1 |

Ebenfalls gekauft, aber **nicht nötig**: [JST-SYP- und JST-PH-2.0-Kabel](https://www.amazon.de/dp/B08XLT9HF5). Für die Buchsen des Boards sind sie zu groß.

Werkzeug: Lötkolben, Multimeter (zum Ausmessen der Erweiterungsbuchse vor dem Löten), Innensechskant lang für die Zellenschrauben, 3,2-mm-Bohrer zum Aufreiben der Löcher im NFC-Leser.

Die Verdrahtung steht im Lötplan: [`soldering-plan.pdf`](soldering-plan.pdf). Die Firmware steht ganz unten.

## Schrauben und Kleinteile

| Wofür | Schraube | Menge |
|---|---|---|
| Wägezelle, festes Ende, von unten | Zylinderkopf M5 × 16 oder M4 × 16, je nach Gewinde der Zelle | 2 |
| Teller an das bewegliche Zellenende, von oben | Senkkopf M5 × 25 oder M4 × 25 | 1 |
| NFC-Leser auf die Säulen | M3 × 8, selbstschneidend in Kunststoff. Löcher im Leser vorher mit 3,2 mm von Hand aufreiben. | 2 |
| Display an die Blende | M3 × 4, selbstschneidend. Längere Schrauben stoßen an die Sichtseite. | 4 |
| Blende an den Korpus, von unten durch den Boden | M3 × 10, Linsenkopf (ISO 7380), selbstschneidend in Kunststoff | 4 |
| Abdeckring an den Korpus, von unten durch den Boden | M3 × 10, Linsenkopf (ISO 7380), selbstschneidend in Kunststoff | 2 |
| Gummifüße selbstklebend Ø 10 × 2,5 | | 4 |

Zusammen: 6 × M3 × 10, 2 × M3 × 8, 4 × M3 × 4, 2 × M4/M5 × 16, 1 × M4/M5 × 25.

Zu den M3 × 10 von unten: Die Köpfe sitzen in 1,5 mm tiefen Senkungen (Ø 6,5). Die Gummifüße stehen 1 mm unter dem Boden vor. Ein Kopf darf deshalb höchstens 2,5 mm hoch sein, sonst steht die Waage auf den Schrauben statt auf den Füßen. Linsenkopf ISO 7380 (1,65 mm) passt. Zylinderkopf DIN 912 (3 mm) passt nicht.

## Zusammenbau

1. Wägezelle mit dem **Kabelende nach vorn** (Richtung Display) auf den Klotz legen und von unten mit den 2 Zylinderkopfschrauben festschrauben. Dafür einen langen Innensechskant durch die Bohrung stecken.
2. HX711 in die Mulde legen: Lötseite nach unten, Dupont-Stecker nach oben. Mit einem Tropfen Heißkleber am Rand sichern. Die Drähte der Zelle mit Schlaufe verlegen, nicht straff.
3. NFC-Leser mit der **Bauteilseite nach unten** auf die zwei Säulen schrauben. Die Dupont-Stecker zeigen nach vorn zum Display.
4. **Auf dem Tisch:** Blende mit der Sichtseite nach unten hinlegen, Display mit dem Glas ins Fenster legen und mit 4 × M3 × 4 festschrauben. Die USB-Buchse zeigt zur Seite mit der Öffnung im Korpus (rechts). Dann die beiden kleinen Stecker (SPI, Erweiterung) einstecken.
5. Litzen von Leser und HX711 unter den beiden Kabelbrücken zum Display führen und die Reserve flach daneben aufwickeln. Kein Kabel darf den Teller, das bewegliche Zellenende oder die beiden Säulen des Abdeckrings vorn links und rechts berühren.
6. Blende mit dem Display von oben in die schräge Öffnung setzen. Die 4 Beine stehen auf dem Boden.
7. Abdeckring aufsetzen. Die dünne Feder auf der Unterseite gehört in die feine Fuge im Wandrand. Die zwei Säulen stehen vorn in den Ecken über den Löchern im Boden. Vorn liegt der Ring auf der Oberkante der Blende.
8. Waage vorsichtig auf die Seite legen. Blende (4 Löcher) und Ring (2 Löcher, die beiden äußeren vorn) von unten mit 6 × M3 × 10 festschrauben. Die Schrauben schneiden ihr Gewinde selbst, also nur handfest anziehen.
9. Waage aufstellen. Teller einlegen (der Sattel greift über die Zelle) und mit der Senkschraube von oben festschrauben. Der Teller passt durch die Öffnung im Ring.
10. Gummifüße in die Mulden kleben.
11. USB-C-Kabel rechts einstecken.

Ausbau der Blende: Waage auf die Seite legen, die 6 Schrauben lösen, Teller abschrauben, Ring abheben, Blende herausnehmen.

## Prüfwerte (Fusion, 10.12.2026)

| Paar | Abstand |
|---|---|
| Teller – Ring, Korpus, Blende | 2,6 mm |
| Ringsäule – Teller | 5,4 mm |
| Ringsäule – Korpuswand, Kabelbrücke | 5,9 mm |
| Ringsäule – HX711 | 16,7 mm |
| Ringsäule – Blende | 10,3 mm |
| Ringsäule – Korpusboden | 0,2 mm |
| Ring – Display | 8,2 mm |
| Feder – Zierfuge | 0,15 mm je Seite, 0,3 mm zum Grund |

Die Säulen stehen bei x 80, y ±67 (Tellermitte = 0, Display bei +x). Das Kernloch ist Ø 2,6 und 10 mm tief. Das Loch im Boden hat Ø 3,4, die Senkung Ø 6,5 × 1,5 mm.

Der Ring ist 2 mm dick und liegt auf dem Wandrand. Vorn läuft er mit einer 45°-Fase aus und endet 0,2 mm über der Blende, danach beginnt die 25°-Displayschräge. Eine Fase genau in Verlängerung der 25°-Schräge ließe sich umgedreht nur mit Stützen auf der Sichtseite drucken.

## Bilder

Im Ordner `images/`:

- `h2-v3-1-overview.png`: alle Teile
- `h2-v3-2-ring-columns.png`: Ring mit den zwei Säulen und Blende, ohne Korpus und Teller
- `h2-v3-3-bottom.png`: Unterseite mit den Schraubenlöchern

## Firmware und App

1. ESPHome installieren (2026.11.3 oder neuer, ältere Fassungen haben Sicherheitslücken in der Einrichtungsseite) und den Ordner `firmware/` öffnen.
2. In Layerholm unter *Einstellungen › Funktionen* die Waage einschalten.
3. `secrets.example.yaml` als `secrets.yaml` kopieren und ausfüllen. Den Geräteschlüssel aus *Einstellungen › Waage* trägst du dort ein. Bei `app_url` steht die Adresse deiner App plus `/api/scale`. Die Datei bleibt bei dir und kommt nicht ins Git.
4. Die Waage einmal per USB flashen: `esphome run layerholm-scale.yaml`. Spätere Updates gehen per WLAN.
5. Kalibrieren: Am Gerät unter „Kalibrieren“ ein bekanntes Gewicht auflegen.

### WLAN einrichten und wechseln

Die Waage bekommt dein WLAN beim Flashen aus `secrets.yaml`. Findet sie es nicht, öffnet sie nach etwa zwei Minuten ihr eigenes WLAN „Waage-Einrichtung“. Dort trägst du ein neues WLAN ein. Die App hat dafür unter *Waage selbst bauen* eine Karte mit Schritten und QR-Code.

Neuer Router oder neues Passwort (heißen Netz und Passwort wie vorher, ist nichts zu tun):

1. Waage einschalten und etwa zwei Minuten warten.
2. Handy mit „Waage-Einrichtung“ verbinden. Das Passwort ist `fallback_ap_password` aus `secrets.yaml`.
3. Die Einrichtungsseite öffnet sich. Sonst im Browser `http://192.168.4.1/` öffnen und notfalls die mobilen Daten kurz ausschalten.
4. WLAN wählen (nur 2,4 GHz), Passwort eintragen, speichern.
5. Das neue WLAN auch in `secrets.yaml` eintragen. Sonst nimmt die Waage nach dem nächsten Firmware-Update wieder das alte.

Hat die App eine neue Adresse bekommen, ändere `app_url` in `secrets.yaml` und flashe die Waage neu.

Die Einrichtungsseite nimmt auch eine neue Firmware an, ohne das Update-Passwort zu fragen. Wer das Passwort des Waagen-WLANs kennt, kann also die Waage übernehmen und dein gespeichertes WLAN auslesen. Nimm ein langes eigenes Passwort, nie das Beispielwort aus der Vorlage.

Ungeprüft: Diesen Weg hat noch niemand an einer echten Waage erprobt.

### Secrets-Schlüssel

`secrets.yaml` braucht genau diese sechs Schlüssel: `wifi_ssid`, `wifi_password`, `fallback_ap_password` (eigenes WLAN der Waage, mindestens 8 Zeichen), `ota_password`, `app_url` (Adresse der App plus `/api/scale`) und `scale_key` (Geräteschlüssel aus der App).

### Bauen mit Docker (ohne ESPHome-Installation)

Im Ordner `scale/firmware/` mit ausgefüllter `secrets.yaml`:

```
docker run --rm -v "$PWD":/config ghcr.io/esphome/esphome:2026.11.3 compile layerholm-scale.yaml
```

Die fertige Datei liegt danach unter `.esphome/build/layerholm-scale/build/firmware.ota.bin` (für USB: `firmware.factory.bin`). Das Image ist auf 2026.11.3 festgelegt, damit lief der Bau am 14.12.2026 durch (RAM 30 %, Flash 70 %). Die Fassung 2.7 lief am 14.12.2026 an der echten Waage: Wiegen und Buchung in der App geprüft. Die Fassung 2.8 (Wiegen ohne Chip) ist am 22.12.2026 mit ESPHome 2026.11.3 gebaut: RAM 30,0 % (54184 von 180736 Byte), Flash 69,6 % (1277167 von 1835008 Byte). An der Waage des Entwicklers wiegt sie Rollen ohne Chip. Wiegen mit Chip ist mit 2.8 ungeprüft.
