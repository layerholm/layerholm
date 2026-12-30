# Layerholm – alte Namen und alte Fassungen

Was hier steht: die Namen von vor der Beta (Ordner, Datenbank, Variablen, API-Pfade) und die Rückwege auf Fassungen von vor dem 15.12.2026. Das brauchst du nur, wenn du eine solche Fassung hattest. Was woanders steht: Installieren und Aktualisieren in [INSTALLATION.md](INSTALLATION.md), Technik für Betreiber in [OPERATION.md](OPERATION.md).

Die Erweiterungen von Home Assistant heißen seit Version 2026.2 Apps (früher Add-ons). Hier steht weiter „Add-on“.

## Umstieg von älteren Fassungen

Das hier brauchst du nur, wenn du eine ältere Fassung von Layerholm hattest. Eine neue Installation überspringt den Abschnitt.

### Erstes Konto nach dem Update

Hatte deine alte Fassung noch keine Konten, fragt die App beim ersten Aufruf nach dem Update nach einem Admin-Konto.

### Neue Namen der Ordner im Datenordner

Die Unterordner und einige Dateien im Datenordner haben englische Namen bekommen. **Beim ersten Start der neuen Fassung benennt Layerholm sie selbst um.** Du musst nichts tun und nichts neu einrichten.

- Der Umzug ist ein einziges `rename` je Ordner und ändert keine Datei.
- Liegen der alte und der neue Ordner beide da, mischt Layerholm nichts: Es nimmt den neuen, lässt den alten stehen und schreibt eine Warnung ins Protokoll.
- Ein leerer, vorab angelegter neuer Ordner weicht dem alten.

| Früher | Jetzt |
|---|---|
| `kaufbelege` | `purchase-receipts` |
| `bibliothek` | `library` |
| `zeitraffer` | `timelapse` |
| `warteschlange` | `queue` |
| `druckdateien` | `printfiles` |
| `fotos` | `photos` |
| `archiv` | `archive` |
| `wunsch-fotos` | `wish-photos` |
| `quarantaene` | `quarantine` |
| `schriften` | `fonts` |
| `pforte` (Docker und Add-on) | `gateway` |
| `geraet-kennung` | `device-id` |
| `druck-grafik.png` | `print-graphic.png` |
| `hintergrund.img` | `background.img` |
| `hms-texte.json` | `hms-texts.json` |
| `pforte-kapseln.json` | `gateway-capsules.json` |
| `pforte-kapsel.key` | `gateway-capsule.key` |
| `pforte-neuaufbau.offen` | `gateway-rebuild.pending` |
| `loeschliste.json` | `delete-list.json` |
| `loeschliste.vorher.json` | `delete-list.before.json` |
| `loeschliste.log` | `delete-list.log` |
| `drucker-zertifikate.json` | `printer-certificates.json` |
| `drucker-zertifikate.json.vorher` | `printer-certificates.json.before` |
| `ha-sicherung.db` | `ha-backup.db` |
| `ha-sicherung-wiederherstellen.db` | `ha-backup-restore.db` |

Gleich geblieben sind `backups`, `clips`, `clamav` und `layerholm.db`.

Außerdem heißen diese Dateien, Ordner und Namen jetzt anders:

- Die Löschliste und die gemerkten Drucker-Zertifikate heißen seit dem 16.12.2026 `delete-list.json` und `printer-certificates.json`. Layerholm benennt sie beim Start um, der Rückweg stellt die alten Namen wieder her.
- Die Schlüsselkopie für die Pforte heißt `gateway-key.json` (vorher `pforte-schluessel.json`).
- Der Datenordner der Pforte heißt `/var/lib/layerholm-gateway` (vorher `/var/lib/layerholm-pforte`), ihre Datei `gateway.db` (vorher `pforte.db`).
- Der Sitzungs-Cookie heißt `gateway_session` (vorher `pforte_sitzung`).

Die alten Namen gelten bis zur übernächsten Fassung weiter. Das Update benennt um, `--rollback` benennt zurück. Die Netzwerkfreigabe heißt weiter `druckdateien`, und ihre Unterordner `Drucke`, `Warteschlange` und `Bibliothek` bleiben, weil du sie am PC siehst.

- **Sicherungen:** Neue Pakete heißen `layerholm-media-…`, `layerholm-complete-…` und `layerholm-migration-…`. Alte Pakete (`layerholm-medien-…`, `layerholm-komplett-…`, `layerholm-umzug-…`) mit den alten Ordnernamen spielst du weiter zurück. Layerholm legt die Dateien in die neuen Ordner.
- **Docker:** `docker-compose.yml` nennt den Host-Ordner jetzt `./data` (früher `./daten`). Hast du schon einen Ordner `daten`, behalte ihn:
  1. Trage in der neuen `docker-compose.yml` die Zeile `./daten:/data` ein (statt `./data:/data`). Du musst nichts umbenennen.
  2. Packst du ein neues Paket aus, ersetzt es deine `docker-compose.yml`. Trage die Zeile dann wieder ein.
  3. Vergisst du es, startet die App leer und sagt es auf der Einrichtungsseite („Dein Datenordner ist leer“) und im Protokoll. Lege dann **kein Konto an**: Halte Layerholm an, ändere die Zeile auf `./daten:/data` und starte neu.

  Verschiebe oder benenne nichts: `mv daten data` verschachtelt die Daten in `data/daten`, wenn `data` schon da ist. Ein NAS-Ordner, den du nach `/data/druckdateien` eingehängt hast, bleibt in Gebrauch. Layerholm legt dann `printfiles` als Verknüpfung darauf an. Hänge ihn künftig als `/data/printfiles` ein.
- **Linux und Proxmox:** `install.sh` benennt `druckdateien` und `bibliothek` selbst um, zieht den Pfad der Samba-Freigabe nach (Kopie: `smb.conf.before-printfiles`) und ändert einen Standardpfad in `/etc/default/layerholm`. Eigene Pfade bleiben.
- **Windows:** Das Setup benennt `bibliothek` in `library` um und den Datenordner der Gast-Pforte `C:\ProgramData\Layerholm-Pforte` in `Layerholm-Gateway`.
  - Das passiert nach dem Sichern der Programmdateien. Gelingt es nicht, etwa weil ein Programm den Ordner offen hält, bleibt der alte Name in Gebrauch, und ein nächstes Setup versucht es wieder.
  - `rollback-windows.ps1` und der Rückroll im Setup geben den Ordner einer vorigen Fassung mit dem alten Programmordner `pforte\` unter dem Namen `Layerholm-Pforte` zurück. Eine Fassung, die schon `gateway\` hat (zum Beispiel 07d2fcbf), liest den Ordner aus ihrer Dienstdatei; er heißt dann weiter `Layerholm-Gateway`.
  - `installation.json` und die Parameter heißen `-Data` und `-Library`. `-Daten` und `-Bibliothek` gelten als Alias weiter, ebenso `-KeinBrowser`, `-KeinDialog`, `-KeinAutostart`, `-Einrichten` und in `uninstall-windows.ps1` `-Ja`, `-DatenBehalten`, `-NodeEntfernen`. Dann erscheint der Hinweis „veraltet“, und ein Vermerk landet in `legacy-names.tsv`.
- **Zurück zur vorigen Fassung:** Unter Linux erledigt `bash install.sh --rollback --yes` die Ordner, den Datenstand und die Variablen ([Rückweg auf Fassungen von vor dem 15.12.2026](#rückweg-auf-fassungen-von-vor-dem-15122026)). Von Hand gehst du bei einer vorigen Fassung von vor dem 15.12.2026 so vor:
  1. Stoppe Layerholm.
  2. Spiele die Kopie `backups/before-update-….db` (bei einem älteren Stand `vorher-update-….db`) von vor dem Umzug ein.
  3. Benenne die Ordner aus der Tabelle zurück (von rechts nach links). Unter Docker gehst du nach [Stände vor dem 15.12.2026](#stände-vor-dem-15122026).
  4. Starte erst dann die alte Fassung.

### Neue Namen in der Datenbank und bei den Sicherungen

Einstellungen, Tabellen, Spalten und Sicherungsdateien haben englische Namen bekommen. **Beim ersten Start der neuen Fassung zieht Layerholm um.** Du musst nichts tun und nichts neu einrichten.

**So läuft der Umzug:**

- Vorher legt Layerholm genau eine Kopie `backups/before-update-….db` an (verschlüsselt, wenn die Verschlüsselung an ist). Ohne diese Kopie startet die Fassung gar nicht erst: Kann Layerholm sie nicht anlegen (kein Platz, Ordner nicht beschreibbar), bricht der Start mit einer Meldung ab, und die Datenbank bleibt unberührt.
- Der Umzug läuft in einer einzigen Transaktion. Bricht der Start mittendrin ab, steht die Datenbank beim nächsten Start wie vorher da, und der Umzug beginnt von vorn.
- Den Umzug erkennst du im Protokoll an der Zeile „Namen auf Englisch umgestellt“. Ein zweiter Start ändert nichts mehr.
- Update-Kopien löscht Layerholm nach 90 Tagen. Unter *Einstellungen › Speicherplatz* kannst du sie früher löschen.

**Zurück zur vorigen Fassung:** Die ältere Fassung kennt die neuen Namen in der Datenbank nicht. Dafür ist die Kopie `before-update-….db` da.

**Alte Namen, die liegen bleiben:** Gibt es nach einem Zurückspielen sowohl eine alte als auch eine neue Tabelle, Spalte oder Einstellung, legt der Umzug die alte als `<Name>_aside_<Datum>` beiseite und meldet sie unter *Mehr › Status* mit einer Anleitung. Dasselbe gilt für den Rückweg mit `--values-back`. So räumst du auf:

1. Prüfe, was beiseitesteht, und übernimm, was du brauchst.
2. Lösche den Rest mit `node lib/db/names-rollback.js --drop-aside --data <Datenordner>`, während die App steht.

Beiseitegelegte Tabellen löscht die App nach 90 Tagen selbst, Spalten und Einstellungen nicht.

**Sicherungen.** **Alte Sicherungen mit den alten Namen spielst du weiter zurück.** Das gilt für die alten Dateinamen, die alten Ordner im Paket und die alten Tabellen- und Spaltennamen in der Datenbank. Die App liest auch den alten Kopf `X-Paket-Passwort` und alle alten Dateinamen.

| Was | Jetzt | Früher |
|---|---|---|
| Medienpaket | `layerholm-media-…tar` | `layerholm-medien-…` |
| Komplettsicherung | `layerholm-complete-…tar` | `layerholm-komplett-…` |
| Umzugspaket (mit `-database-only` nur die Datenbank) | `layerholm-migration-…tar` | `layerholm-umzug-…` |
| Kopien vor Update, Zurückspielen und Rückweg | `before-…` (`before-update-…`, `before-rollback-…`) | `vorher-…` |
| Kopie für das Home-Assistant-Add-on | `ha-backup.db` | `ha-sicherung.db` |
| Kopfzeile für das Passwort | `X-Package-Password` | `X-Paket-Passwort` |
| Dateien der CSV-Ausgabe | `stock-…`, `costs-…`, `prints-…` | `lager-…`, `kosten-…`, `drucke-…` |

- Das nächtliche Paket `layerholm-JJJJ-MM-TT.tar` heißt wie vorher.
- Das Umzugspaket enthält die Datei `layerholm-migration.json`.
- **Beim Rückweg** benennt das Werkzeug die `before-…`-Dateien im Ordner `backups` zurück in `vorher-…`, damit die vorige Fassung sie als „Stand vorher“ findet.
- Die Dateien, die neben diesen Kopien liegen, heißen jetzt `.names` und `.pending` (früher `.namen` und `.offen`). Die App liest beide, der Rückweg benennt sie zurück.
- Das Add-on legt die Kopie für die Home-Assistant-Sicherung übergangsweise unter beiden Namen ab (`ha-backup.db` und `ha-sicherung.db`). Darum startet auch eine vorige Fassung des Add-ons nach dem Zurückspielen mit deinen Daten. Den alten Namen schreibt eine spätere Fassung nicht mehr.

**Einstellungsschlüssel.** Das ändert sich nur, wenn du die Schlüssel von außen ansprichst (zum Beispiel `PUT /api/settings` aus einer Automation). Verwende dann die neuen Namen. Ein alter oder unbekannter Schlüssel in `PUT /api/settings` antwortet mit 400 („Unbekannte Einstellung: …“); bei einem alten Namen nennt die Meldung den neuen.

| Alter Schlüssel | Neuer Schlüssel |
|---|---|
| `mehrfarb_name` | `multicolor_name` |
| `kamera_schleuse` | `camera_gate` |
| `kamera_abstand_s` | `camera_gap_s` |
| `kal_max_auftraege` | `cal_max_orders` |
| `kal_stunden` | `cal_hours` |
| `gast_datenschutz_kontakt` | `guest_privacy_contact` |
| `gast_kunden` | `guest_customers` |
| `gast_impressum` | `guest_imprint` |
| `gast_datenschutzerklaerung` | `guest_privacy_policy` |
| `pforte_gast_loeschen` | `gateway_guest_delete` |
| `pforte_gast_adresse` | `gateway_guest_address` |
| `pforte_loesch_tage` | `gateway_delete_days` |
| `pforte_ip_tage` | `gateway_ip_days` |
| `pforte_loesch_warteschlange` | `gateway_delete_queue` |
| `pforte_neuaufbau_auto` | `gateway_rebuild_auto` |
| `pforte_von_aussen` | `gateway_external` |
| `pforte_absicherung` | `gateway_protection` |
| `material_hilfe` | `material_help` |
| `sicherung_medien` | `backup_media` |
| `sicherung_nas_platz` | `backup_nas_space` |
| `sicherung_stufen` | `backup_levels` |
| `datenbank_beiseite` | `database_aside` |
| `belegarchiv` | `receipt_archive` |
| `belegarchiv_pass` | `receipt_archive_pass` |
| `belegarchiv_status` | `receipt_archive_status` |
| `komplett_status` | `complete_status` |
| `haftung_verkauf` | `sale_liability` |
| `nutzungsart` | `usage_type` |
| `hms_eigene_texte` | `hms_own_texts` |
| `ki_provider` | `ai_provider` |
| `nas_nach_umzug` | `nas_after_migration` |
| `ki_url` | `ai_url` |
| `ki_timeout` | `ai_timeout` |
| `ki_model` | `ai_model` |
| `ki_api_url` | `ai_api_url` |
| `ki_vision_model` | `ai_vision_model` |
| `ki_threads` | `ai_threads` |
| `ki_api_model` | `ai_api_model` |
| `ki_api_key` | `ai_api_key` |
| `beleg_ocr` | `receipt_ocr` |
| `beleg_auto` | `receipt_auto` |
| `beleg_ki_ungeschwaerzt` | `receipt_ai_unmasked` |
| `sicherung_verschluesselung` | `backup_encryption` |
| `sicherung_belege_voll` | `backup_receipts_full` |
| `sicherung_medien_ausgelassen` | `backup_media_skipped` |
| `sicherung_belege_nur_neue` | `backup_receipts_new_only` |
| `belegarchiv_stand_ziele` | `receipt_archive_targets` |
| `belegarchiv_loeschen` | `receipt_archive_delete` |
| `offsite_medien` | `offsite_media` |
| `komplett` | `complete_plan` |
| `belegarchiv` | `receipt_archive` |
| `ha_wiederhergestellt` | `ha_restored` |
| `letzte_version` | `last_version` |
| `scale_geraete` | `scale_devices` |
| `scale_lager` | `scale_stock` |
| `scale_leser_key` | `scale_reader_key` |
| `scale_stufe2` | `scale_level2` |
| `geraet_kennung` | `device_id` |
| `update_stand` | `update_state` |
| `pforte_katalog` | `gateway_catalog` |
| `pforte_notfall` | `gateway_emergency` |
| `pforte_notfall_offen` | `gateway_emergency_open` |
| `pforte_notfall_seit` | `gateway_emergency_since` |
| `pforte_integritaet` | `gateway_integrity` |
| `pforte_neuaufbau_bericht` | `gateway_rebuild_report` |
| `pforte_db_id` | `gateway_db_id` |

**Tabellen.**

| Alter Name | Neuer Name |
|---|---|
| `zubehoer_bestand` | `accessory_stock` |
| `kaufbeleg_docs` | `purchase_receipt_docs` |
| `kaufbeleg_geraete` | `purchase_receipt_devices` |
| `rechnungsnummern_vergeben` | `invoice_numbers_issued` |
| `belegarchiv_files` | `receipt_archive_files` |
| `pforte_loeschung` | `gateway_deletion` |
| `pforte_loeschprotokoll` | `gateway_deletion_log` |
| `pforte_gaeste` | `gateway_guests` |
| `pforte_sperre_wartend` | `gateway_block_pending` |
| `pforte_wunsch_ref` | `gateway_wish_ref` |
| `pforte_auskunft_offen` | `gateway_inquiry_open` |
| `pforte_loesch_wartend` | `gateway_delete_pending` |
| `pforte_loesch_zeiten` | `gateway_delete_times` |
| `ki_jobs` | `ai_jobs` |
| `ki_alias` | `ai_alias` |
| `sorte_tags` | `sort_tags` |
| `unkosten` | `overhead_contributions` |
| `pforte_dateien` | `gateway_files` |
| `pforte_geloescht` | `gateway_deleted` |

**Spalten.**

| Alte Spalte | Neue Spalte |
|---|---|
| `printer_jobs.book_grund` | `printer_jobs.book_reason` |
| `wish_messages.art` | `wish_messages.kind` |
| `wishes.modell_aus_wunsch` | `wishes.model_from_wish` |
| `wishes.gast_antwort_at` | `wishes.guest_reply_at` |
| `wishes.werkstatt_gelesen_bis` | `wishes.workshop_read_until` |
| `users.gesperrt_at` | `users.blocked_at` |
| `users.verlaengert_at` | `users.extended_at` |
| `users.dauerhaft` | `users.permanent` |
| `users.kennwort_stark` | `users.password_strong` |
| `customers.kundenart` | `customers.customer_type` |
| `hotends.platz` | `hotends.tool_slot` |
| `hotends.platz_fach` | `hotends.slot_compartment` |
| `hotends.wechsler` | `hotends.changer` |
| `hotends.vermisst` | `hotends.missing` |
| `locations.materialien` | `locations.materials` |
| `locations.nur_status` | `locations.only_status` |
| `locations.nur_zubehoer` | `locations.only_accessories` |
| `printers.kamera_url` | `printers.camera_url` |
| `purchase_receipt_devices.beleg_id` | `purchase_receipt_devices.receipt_id` |
| `purchase_receipt_devices.inklusive` | `purchase_receipt_devices.included` |
| `spools.wiegen_g` | `spools.weigh_g` |
| `wishes.gast_antwort` | `wishes.guest_reply` |
| `wishes.gast_hinweis` | `wishes.guest_hint` |
| `wishes.gesehen` | `wishes.seen` |
| `wishes.farben_mehr` | `wishes.more_colors` |
| `wishes.zweck` | `wishes.purpose` |
| `wishes.wunsch_bis` | `wishes.wanted_by` |
| `wishes.gast_gelesen_bis` | `wishes.guest_read_until` |
| `wishes.abhol_hinweis` | `wishes.pickup_hint` |
| `wishes.abholbereit` | `wishes.ready_for_pickup` |
| `wishes.foto_fertig` | `wishes.finished_photo` |
| `wishes.foto_fertig_gesendet` | `wishes.finished_photo_sent` |
| `wishes.termin_tag` | `wishes.appointment_day` |
| `wishes.termin_zeit` | `wishes.appointment_time` |
| `wishes.termin_von` | `wishes.appointment_by` |
| `wishes.termin_stand` | `wishes.appointment_state` |
| `wishes.pforte_gesendet` | `wishes.gateway_sent` |
| `wishes.pforte_msg_bis` | `wishes.gateway_msg_until` |
| `wishes.pforte_nachr_bis` | `wishes.gateway_guest_msg_until` |
| `wishes.pforte_ref` | `wishes.gateway_ref` |
| `wishes.pforte_rev` | `wishes.gateway_rev` |
| `wish_messages.von` | `wish_messages.sender` |
| `wish_messages.pforte_id` | `wish_messages.gateway_id` |
| `wish_images.pforte_id` | `wish_images.gateway_id` |
| `wish_images.message_pforte_id` | `wish_images.message_gateway_id` |
| `calib.sorte_key` | `calib.sort_key` |
| `sort_tags.sorte_key` | `sort_tags.sort_key` |
| `invoice_numbers_issued.vergeben_at` | `invoice_numbers_issued.issued_at` |
| `trash.zurueck_am` | `trash.restored_at` |
| `gateway_deletion.pforte_zaehler` | `gateway_deletion.gateway_counter` |
| `gateway_delete_pending.vorgemerkt_am` | `gateway_delete_pending.marked_at` |
| `gateway_deletion.art` | `gateway_deletion.kind` |
| `gateway_deletion.app_teil` | `gateway_deletion.app_part` |
| `gateway_deletion.seit` | `gateway_deletion.since` |
| `gateway_deletion.versuche` | `gateway_deletion.attempts` |
| `gateway_deletion.letzter_fehler` | `gateway_deletion.last_error` |
| `gateway_delete_pending.zaehler` | `gateway_delete_pending.counters` |
| `gateway_guests.einladung_bis` | `gateway_guests.invitation_until` |
| `gateway_guests.laeuft_ab_am` | `gateway_guests.expires_at` |
| `gateway_guests.dauerhaft` | `gateway_guests.permanent` |
| `gateway_guests.konto_id` | `gateway_guests.account_id` |
| `gateway_guests.angelegt_am` | `gateway_guests.account_created_at` |
| `gateway_guests.konto_tage` | `gateway_guests.account_days` |
| `gateway_deletion_log.zeit` | `gateway_deletion_log.time` |
| `gateway_deletion_log.art` | `gateway_deletion_log.kind` |
| `gateway_deletion_log.konto_nr` | `gateway_deletion_log.account_no` |
| `gateway_deletion_log.pforte` | `gateway_deletion_log.gateway` |
| `gateway_deletion_log.liste` | `gateway_deletion_log.listed` |
| `gateway_deletion_log.hinweis` | `gateway_deletion_log.notice` |
| `gateway_block_pending.seit` | `gateway_block_pending.since` |
| `gateway_block_pending.versuche` | `gateway_block_pending.attempts` |
| `gateway_block_pending.letzter_fehler` | `gateway_block_pending.last_error` |
| `gateway_delete_times.zeit` | `gateway_delete_times.time` |
| `gateway_inquiry_open.seit` | `gateway_inquiry_open.since` |
| `gateway_inquiry_open.grund` | `gateway_inquiry_open.reason` |
| `gateway_files.datei_id` | `gateway_files.file_id` |
| `gateway_files.ergebnis` | `gateway_files.result` |
| `gateway_files.grund` | `gateway_files.reason` |
| `gateway_files.gemeldet` | `gateway_files.reported` |
| `gateway_files.versuche` | `gateway_files.attempts` |
| `gateway_files.groesse` | `gateway_files.size_bytes` |
| `gateway_deleted.erledigt` | `gateway_deleted.done` |

**Auswirkung auf Skripte.** Die API zeigt Spalten unter ihrem Spaltennamen. Darum ändern sich dort Felder:

- `GET /api/wishes` liefert `guest_reply_at`, `model_from_wish` und `workshop_read_until` statt `gast_antwort_at`, `modell_aus_wunsch` und `werkstatt_gelesen_bis`. Dasselbe gilt für jede andere umbenannte Spalte der Tabelle oben, soweit eine Antwort sie zeigt.
- Der Datenexport `/api/comfort/all.zip` (alt `/api/komfort/alles.zip`) benennt die CSV-Dateien nach den neuen Tabellennamen (zum Beispiel `gateway_guests.csv`, `invoice_numbers_issued.csv`) und trägt die neuen Spaltenköpfe. Liest du die ZIP mit einem Programm, stelle das um. Die Datei `LIESMICH.txt` im ZIP führt die umbenannten Tabellen und Spalten als Liste „alt → neu“.

Die Oberfläche der App nutzt die alten Felder nicht mehr.

**Gast-Pforte.** Die Spalten und Tabellen der Gast-Pforte in der App-Datenbank (Gästeliste, Löschwarteschlange, Löschprotokoll, wartende Sperren, Dateiliste) heißen ebenfalls neu. Die Pforte selbst und ihre Datenbank bleiben, wie sie sind.

- Die Antworten von `GET /api/gateway/status` (`loeschung_offen`) tragen die neuen Namen `kind`, `since`, `attempts`, `last_error` und `app_part`.
- Die Antworten von `GET /api/gateway/deletion-log` tragen die neuen Namen `time`, `account_no`, `gateway`, `listed` und `notice`.
- Die Gästeliste `GET /api/gateway/guests` behält ihre Feldnamen.

**Wünsche.** Die Spalten der Wünsche, ihrer Nachrichten und Fotos (Pforte, Abholung, Termin) heißen ebenfalls neu.

- Die Verbindung zur Gast-Pforte bleibt, wie sie ist: Pforte und App tauschen dieselben Felder wie bisher aus, eine ältere Pforte arbeitet mit der neuen App weiter.
- In den Anfragen an `POST /api/wishes` und `PUT /api/wishes/<id>` gelten die alten Feldnamen (`zweck`, `farben_mehr`, `wunsch_bis`, `gesehen`) weiter. Die Antworten tragen nur die neuen.
- Die Einstellung `komplett` bleibt unverändert (sie steht als Objekt in der API). Sie zieht in einem späteren Schritt um. Das Beleg-Archiv (`receipt_archive`) hat seine neuen Wörter schon, siehe den nächsten Abschnitt.

### Neue Wörter in gespeicherten Einstellungen

Einige gespeicherte Wörter in den Einstellungen sind jetzt englisch. **Beim ersten Start der neuen Fassung stellt Layerholm sie um** (Namensstand 17). Du musst nichts tun. Die Sicherung `before-update-….db` und der Rückweg gelten wie im Abschnitt „Neue Namen in der Datenbank und bei den Sicherungen“. Rechnungsnummern, Zähler und fertige Rechnungen bleiben unberührt. Alte Sicherungen spielst du weiter zurück.

Das betrifft dich nur, wenn du Einstellungen, Webhooks oder die KI-Schnittstelle (MCP) von außen ansprichst. Alte Wörter nimmt Layerholm in Anfragen weiter an. Antworten und Webhooks tragen nur die neuen.

| Wo | Alt | Neu |
|---|---|---|
| Beleg-Archiv, Felder | `ziel`, `belege`, `kunden` | `destination`, `receipts`, `customers` |
| Beleg-Archiv, Ziel | `eigen` | `own` |
| Beleg-Archiv, Zeitplan | `beleg`, `taeglich`, `woechentlich`, `hand` | `receipt`, `daily`, `weekly`, `manual` |
| Meldungsarten, Telegram-Gruppe, Webhook-Ereignisse | `mahnung` | `dunning` |
| | `pforte` | `gateway` |
| | `pforte_sicherheit` | `gateway_security` |
| | `zertifikat` | `certificate` |
| | `belegarchiv` | `receipt_archive` |
| KI-Anbieter (`ai_provider`) | `aus` | `off` |
| Rechnungsliste und Mahnliste, Filter `status` | `offen`, `teilbezahlt`, `ueberfaellig`, `bezahlt`, `storniert`, `erstattung`, `erledigt`, `korrektur` | `open`, `partly_paid`, `overdue`, `paid`, `cancelled`, `refund_due`, `done`, `correction` |
| MCP-Werkzeuge | `lager_suchen`, `lager_uebersicht`, `drucker_status`, `warteschlange`, `drucke_letzte`, `einkaufszettel`, `einkaufszettel_hinzufuegen` | `stock_search`, `stock_overview`, `printer_status`, `print_queue`, `recent_prints`, `shopping_list`, `shopping_list_add` |

Die Auskunftsdatei nach Art. 15 DSGVO (*Kunden › Auskunft herunterladen*) hat englische Schlüssel (zum Beispiel `customer`, `orders`, `receipts`). Die Beschriftungen für den Kunden bleiben deutsch. Der Webhook-Kopf `X-Layerholm-Event` nennt die neuen Ereigniswörter, gespeicherte Webhooks stellt der Umzug selbst um.

### Neue Namen der Umgebungsvariablen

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

### Neue Namen der API-Pfade

Die Pfade der Schnittstelle haben englische Namen bekommen. **Die alten Pfade gelten weiter.** Du musst die Adressen in Skripten, Kurzbefehlen, Home-Assistant-Regeln und gedruckten Etiketten nicht ändern.

- Layerholm schreibt alte Pfade am Eingang auf den neuen Namen um, noch vor jeder Prüfung. Anmeldung, Rolle, Schutz vor fremden Seiten und abgeschaltete Funktionen gelten für alte und neue Pfade gleich.
- Es gibt keine Weiterleitung, auch ein `POST` mit Inhalt kommt an.
- Die Felder in den Antworten ändern sich teils doch (siehe „Auswirkung auf Skripte“ im Abschnitt über die Datenbank).

Damit du siehst, welche Aufrufe du irgendwann umstellen kannst, schreibt Layerholm je Pfadform höchstens eine Zeile pro Stunde ins Protokoll („Alter API-Pfad … ist veraltet“), insgesamt höchstens 50 Zeilen pro Stunde. Zahlen, Schlüssel und freie Pfadteile zählen als `*`. Die Tabelle der Pfade liegt in `lib/http/api-aliases.tsv`.

Auch einige Feldnamen in Anfragen sind neu: `period` statt `zeitraum`, dazu `ai_unredacted`, `liability_confirmed`, `devices`, `confirmation` und `with_linked`. Alte Namen nimmt die App weiter an und zählt sie unter *Mehr › Status › Alte Namen*.

Die Spalte „Dauerhaft“ nennt Pfade, die Dritte aufrufen oder die in gedruckten Unterlagen stehen: Exporte, das Umzugspaket, Etikettendateien, Rechnungen und die Schnittstelle für API-Schlüssel. Für sie ist kein Ende vorgesehen. Bei den anderen gilt dasselbe, aber ohne Zusage.

Nicht umbenannt sind:

- `/api/v1` (Spoolman), `/api/scale`, `/api/spooltag` und `/sync/…`
- die Seiten der Pforte für Gäste und die eigene Schnittstelle der Pforte
- die Adressen im Browser (`#settings`, `#guests`) und die Seitenadressen wie `/a/<Schlüssel>` oder `/R/7`
- die Namen der Parameter in der Adresse

Die Felder in den Antworten heißen dort neu, wo die Spalte der Datenbank umbenannt wurde. Der Pfad `/api/unkosten` heißt jetzt `/api/overhead_contributions` (die Tabelle der Unkostenbeiträge), der alte gilt weiter.

Bei Bereichen mit Unterpfaden gilt die Spalte „Unterpfade“ für jeden Teil hinter dem Bereich. Nummern und Schlüssel bleiben unberührt.

| Alter Bereich | Neuer Bereich | Unterpfade (alt → neu) | Dauerhaft |
|---|---|---|---|
| `/api/public` | `/api/public` | `auftrag` → `order` | nein |
| `/api/alerts` | `/api/alerts` | `speicher` → `storage` | nein |
| `/api/profiles` | `/api/profiles` | `abdeckung` → `coverage` | nein |
| `/api/belegarchiv` | `/api/receipt-archive` | – | nein |
| `/api/blick` | `/api/glance` | – | nein |
| `/api/diagnose` | `/api/diagnosis` | `abbrechen` → `cancel`, `datei` → `file` | nein |
| `/api/druckplus` | `/api/printplus` | `modelle` → `models`, `galerie` → `gallery`, `profil` → `profile`, `statistik` → `stats`, `uebersicht` → `overview` | nein |
| `/api/emptyspools` | `/api/emptyspools` | `abgang` → `outflow` | nein |
| `/api/etikettendrucker` | `/api/label-printers` | `drucken` → `print` | nein |
| `/api/export` | `/api/export` | `drucke.csv` → `prints.csv`, `kosten.csv` → `costs.csv`, `lager.csv` → `stock.csv` | ja |
| `/api/farbtabelle` | `/api/color-table` | – | nein |
| `/api/inventur` | `/api/stocktaking` | – | nein |
| `/api/kaufbeleg` | `/api/purchase-receipts` | `auslesen` → `parse`, `beleg` → `receipt`, `datei` → `file` | nein |
| `/api/ki` | `/api/ai` | – | nein |
| `/api/komfort` | `/api/comfort` | `bericht` → `report`, `etikett` → `label`, `leiste` → `tabbar`, `startseite` → `startpage`, `alles.zip` → `all.zip` | ja |
| `/api/labels` | `/api/labels` | `anlegen` → `create`, `bogen.html` → `sheet.html`, `deckel.3mf` → `cap.3mf`, `etikett.svg` → `label.svg`, `fach.3mf` → `compartment.3mf`, `muster.3mf` → `sample.3mf`, `teil.svg` → `part.svg` | ja |
| `/api/lagerplus` | `/api/stockplus` | `aufraeumen` → `tidy`, `charge` → `batch`, `preise` → `prices`, `reste` → `remnants`, `sorte` → `sort`, `sorten` → `sorts`, `vergleich` → `compare`, `verliehen` → `lent` | nein |
| `/api/library` | `/api/library` | `neu` → `new` | nein |
| `/api/mail` | `/api/mail` | `beleg` → `receipt` | nein |
| `/api/pforte` | `/api/gateway` | `gaeste` → `guests`, `katalog` → `catalog`, `vorschau` → `preview`, `loeschprotokoll` → `deletion-log`, `neuaufbau` → `rebuild`, `notfall` → `emergency`, `zugang` → `access`, `wunsch` → `wish`, `abholung` → `pickup`, `foto` → `photo` | nein |
| `/api/power` | `/api/power` | `ha-steckdosen` → `ha-outlets` | nein |
| `/api/printer` | `/api/printer` | `amsfach` → `ams-slot`, `amsoffen` → `ams-open`, `verbleib` → `remaining` | nein |
| `/api/purchases` | `/api/purchases` | `zulauf` → `inflow` | nein |
| `/api/rechnung` | `/api/invoices` | `gutschrift` → `credit-note`, `mahnung` → `reminder`, `mahnungen` → `reminders`, `mahnliste` → `reminder-list`, `storno` → `cancel`, `zahlung` → `payment`, `angebot` → `quote`, `auswahl` → `selection`, `buch` → `ledger`, `buch.csv` → `ledger.csv`, `offen` → `open`, `projekt` → `project`, `pruefen` → `check`, `steuerart` → `tax-mode` | ja |
| `/api/reparatur` | `/api/repairs` | `teil` → `part` | nein |
| `/api/rueckverfolgung` | `/api/traceback` | – | nein |
| `/api/schnittstelle` | `/api/interface` | – | ja |
| `/api/sicherheit` | `/api/safety` | `notaus` → `emergency-stop`, `rauch` → `smoke`, `trockner` → `dryer` | nein |
| `/api/sicherung` | `/api/backup-plan` | `komplett` → `full`, `schaetzen` → `estimate`, `platz` → `space`, `verschluesselung` → `encryption`, `verschluesselung-einrichten` → `encryption-setup`, `verschluesselung-aendern` → `encryption-change`, `verschluesselung-pruefen` → `encryption-check`, `verschluesselung-code-setzen` → `encryption-code-set`, `verschluesselung-code-neu` → `encryption-code-new`, `verschluesselung-aus` → `encryption-off` | nein |
| `/api/sorte` | `/api/sort-card` | `liste` → `list`, `von` → `from` | nein |
| `/api/status` | `/api/status` | `kamera` → `camera`, `virenscan` → `virus-scan` | nein |
| `/api/storage` | `/api/storage` | `dateien` → `files` | nein |
| `/api/teilrollen` | `/api/partial-spools` | – | nein |
| `/api/umzug` | `/api/migration` | `ha-kopie` → `ha-copy`, `einspielen` → `restore`, `liste` → `list`, `stand` → `state` | ja |
| `/api/unkosten` | `/api/overhead_contributions` | – | nein |
| `/api/verkauf` | `/api/sales` | `dsgvo` → `gdpr`, `jahr.csv` → `year.csv`, `namen` → `names`, `kalender` → `calendar`, `tag` → `day`, `kunden` → `customers`, `personen` → `people`, `jahre` → `years`, `tafel` → `board` | ja |
| `/api/waskostet` | `/api/what-costs` | `datei` → `file`, `optionen` → `options` | nein |
| `/api/wishes` | `/api/wishes` | `auskunft` → `data-info`, `termin` → `appointment`, `projekt` → `project`, `rueckfrage` → `question`, `druckdatei` → `printfile`, `foto` → `photo` | nein |
| `/api/zeitraffer` | `/api/timelapse` | – | nein |
| `/api/zubehoer` | `/api/accessories` | `bestand` → `stock`, `entnahme` → `withdrawal`, `zusammenlegen` → `merge` | nein |
| `/api/zusatzfelder` | `/api/extra-fields` | – | nein |

## Rückweg auf Fassungen von vor dem 15.12.2026

### Linux und Proxmox

Fassungen bis Dezember 2026 nannten die Ordner neben `/opt/layerholm` anders (`.vorige`, `.fehlgeschlagen`). Das neue Skript findet sie und benennt sie um. Gehst du auf eine solche Fassung zurück, bekommt der Ordner der vorigen Fassung wieder den alten Namen, damit ihr Skript ihn findet.

Kennt die vorige Fassung die englischen Namen nicht (alle Stände vor dem 15.12.2026), geht mit dem Programm auch der Datenstand zurück. Das Skript warnt dann mit dem Zeitpunkt der Kopie und ändert ohne `--yes` nichts.

Mit `bash layerholm/install.sh --rollback --yes` spielt es die Datenbank von vor dem Update zurück, benennt die Ordner im Datenordner zurück (`printfiles` wird `druckdateien`, `library` wird `bibliothek`), stellt die alten Namen der Umgebungsvariablen in `/etc/default/layerholm` und `gateway.env` wieder her (Kopie `<Datei>.before-rollback`) und zieht den Pfad der Samba-Freigabe zurück.

**Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen). Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte. Der jetzige Stand bleibt als `backups/vorher-rueckweg-<Datum>.db` liegen, verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist.

Die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück; die Rechnungen bleiben dabei, wie sie sind. **Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen.

Lösche sie nach 90 Tagen: `find <Datenordner>/backups -maxdepth 1 \( -name 'vorher-update-*' -o -name 'vorher-rueckweg-*' \) -mtime +90 -delete`. Ist die Kopie von vor dem Update verschlüsselt, fragt das Skript nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen, oder du setzt `LAYERHOLM_BACKUP_PASSWORD`.

Ohne Passwort ändert es nichts. Schlägt ein Update fehl und rollt das Skript selbst zurück, geschieht dasselbe ohne Rückfrage; fehlt dabei das Passwort, bleibt die neue Fassung installiert, und die vorige startet nicht auf der umgezogenen Datenbank.

Sicherungen der neuen Fassung spielst du in der alten Fassung nicht zurück: Die alte Fassung meldet Erfolg, übernimmt aber die neuen Tabellen nicht, und es fehlen Daten.

### Windows

Kennt `app.old` die englischen Namen nicht (alle Stände vor dem 15.12.2026), geht mit dem Programm auch der Datenstand zurück, wie bei `install.sh --rollback`. Das Skript warnt dann mit dem Zeitpunkt der Kopie und verlangt, dass du `JA` tippst.

Danach spielt es die Datenbank von vor dem Update zurück, benennt `printfiles` und `library` im Datenordner zurück und stellt in den Dienstdateien `layerholm-service.xml` und `layerholm-gateway-service.xml` die alten Namen der Umgebungsvariablen wieder her (Kopie `<Datei>.before-rollback`).

**Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen). Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte.

Der jetzige Stand bleibt als `backups\vorher-rueckweg-<Datum>.db` liegen (verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist); die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück; die Rechnungen bleiben dabei, wie sie sind.

**Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen.

Lösche sie nach 90 Tagen im Ordner `backups` des Datenordners (Windows: `Get-ChildItem backups\vorher-* | Where-Object LastWriteTime -lt (Get-Date).AddDays(-90) | Remove-Item`).

Ist die Kopie von vor dem Update verschlüsselt, fragt das Skript im Fenster nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen, oder du setzt vorher `LAYERHOLM_BACKUP_PASSWORD`.

Fehlt das Passwort oder scheitert das Zurückspielen, **tauscht das Skript nichts**, startet die neue Fassung wieder und nennt den Grund. Die Startmenü-Verknüpfung „Layerholm Bibliothek (Modelle)“ zeigt nach dem Zurückspielen ins Leere (der Ordner heißt wieder `bibliothek`), bis ein neues Setup läuft.

Dasselbe passiert, wenn ein Update nicht startet und das Setup selbst zurückrollt: Es ruft `rollback-windows.ps1 -Auto` vor dem Zurückbenennen auf, ohne Rückfrage.

Die Passwortfrage erscheint in einem Fenster; im stillen Lauf (`/SILENT`, `/VERYSILENT`) fragt das Setup nie (`-NoPrompt`, früher `-KeineFrage`), dort gilt `LAYERHOLM_BACKUP_PASSWORD`.

Wer das Werkzeug `names-rollback.js` selbst ohne Terminal startet, setzt `LAYERHOLM_NO_PROMPT=1` (oder `--no-prompt`); die Passwortfrage gibt sonst nach 120 Sekunden auf (`LAYERHOLM_PROMPT_TIMEOUT_S` ändert die Zeit).

Ohne Passwort bleibt die neue Fassung installiert, die Daten bleiben unberührt, und das Setup endet im stillen Modus mit Rückgabewert 13. Kennt `app.old` die Namen, ändert sich an den Daten nichts.

Diese Abläufe liefen auf Windows 11, auch mit eingeschalteter Verschlüsselung: ohne Passwort endet das Setup mit 13 und nichts geht verloren, mit Passwort klappt der Rückroll.

### Docker

**Steht in deiner bisherigen `docker-compose.yml` noch `image: layerholm:latest`** (so war es bei den frühen Fassungen), heißt dein Abbild `layerholm:latest`. Dann meldet `docker tag ghcr.io/…` „No such image“. Nimm in beiden Wegen stattdessen `docker tag layerholm:latest layerholm:vorige`.

#### Stände vor dem 15.12.2026

Diesen Weg brauchst du nur, wenn die vorige Fassung älter als der 15.12.2026 ist. Dahin verweist dich [Zurück zur vorigen Fassung – Docker](INSTALLATION.md#zurück-zur-vorigen-fassung--docker). **Zuerst die Daten, dann das Abbild.** Die vorige Fassung kennt die neuen Namen der Datenbank und der Ordner nicht.

Startest du sie auf der umgezogenen Datenbank, schaltet sie die Verschlüsselung der Sicherungen still ab, legt leere alte Tabellen neben die vollen, blendet dadurch Daten aus (zum Beispiel Zubehör-Bestand und Belegarchiv) und legt die alten Ordner leer neu an. Darum gehst du in dieser Reihenfolge vor. Die Schritte 3 und 5 brauchst du nur, wenn du die Gast-Pforte benutzt.

Das Abbild bleibt dabei noch das neue, denn das neue Abbild enthält das Werkzeug für den Datenstand.

1. Halte den Container an, im Ordner mit der `docker-compose.yml`:

   ```bash
   docker compose stop
   ```

2. Prüfe, was der Rückweg tut. Das ändert nichts und zeigt die Warnung mit dem Zeitpunkt der Kopie von vor dem Update (`backups/before-update-….db` mit der Datei `.names`, früher `.namen`; bei einem älteren Stand `backups/vorher-update-….db`).

   `--previous /tmp` sagt dem Werkzeug nur, dass die vorige Fassung die neuen Namen nicht kennt; `/tmp` ist ein beliebiger Ordner ohne `lib/db/names-migration.js`.

   `GATEWAY_ENABLED=0` verhindert, dass dabei die Gast-Pforte mitstartet:

   ```bash
   docker compose run --rm --no-deps -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --previous /tmp --check
   ```

3. Setze die Datenbank der Gast-Pforte zurück, **bevor** du den Datenstand zurückspielst, und nur wenn du die Gast-Pforte benutzt (es gibt dann den Ordner `data/gateway`; liegt er woanders als `/data/gateway`, setze `GATEWAY_DATA_DIR` entsprechend).

   Die Pforte hat ihre eigene Datenbank beim Update auf die neuen Namen umgestellt, die vorige Pforte startet damit nicht. Der Befehl bringt Datenbank und Dateien im Ordner auf den Stand der vorigen Pforte, ohne Verlust von Gästen oder Wünschen.

   Er läuft als Benutzer der Pforte (`--user 10100`): Der Ordner gehört ihm, ein Aufruf ohne `--user` meldet „permission denied“. Das Werkzeug fasst nur diesen Ordner an.

   ```bash
   docker compose run --rm --no-deps --user 10100 -e GATEWAY_ENABLED=0 -e GATEWAY_DATA_DIR=/data/gateway layerholm node /app/gateway/server.js --names-back-for /tmp
   ```

   **Läuft die Pforte in einem eigenen Container** (Dienst `guest-gateway`, Ordner `./gateway-data`), gilt der Befehl oben nicht: Er sähe den Ordner nicht und täte nichts. Nimm stattdessen:

   ```bash
   docker compose run --rm --no-deps --user 10100 -e GATEWAY_DATA_DIR=/data/gateway guest-gateway node /app/gateway/server.js --names-back-for /tmp
   ```

   Trag danach in der `docker-compose.yml` den alten Pfad im Container ein (`./gateway-data:/data/pforte`), sonst findet die vorige Fassung den Ordner nicht. Kopier außerdem `gateway-data/sync-schluessel.json` wieder in den Datenordner der App und gib bei `GATEWAY_KEY_FILE` diese Datei an. Schritt 5 entfällt.

4. Spiele den Datenstand zurück. **Was seit dem Update in Layerholm geändert oder angelegt wurde, geht dabei verloren** (Drucke, Projekte, Wünsche, Einstellungen).

   Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten: Kein Beleg geht verloren, keine Nummer wird doppelt vergeben.

   Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Pforte und App zusammenpassen; ihre Wünsche liegen danach nur noch in der Pforte. Nach dem Update gelöschte Gäste kommen nicht wieder, denn der Rückweg wendet die Löschliste auf den zurückgespielten Stand an.

   Der jetzige Stand bleibt als `backups/vorher-rueckweg-<Datum>.db` liegen (verschlüsselt, wenn die Verschlüsselung der Sicherungen an ist); die neue Fassung spielt ihn über *Einstellungen › Datensicherung & Export* zurück.

   Das Werkzeug legt die Datenbank von vor dem Update an ihre Stelle und benennt die Ordner im Datenordner zurück (`printfiles` wird `druckdateien`, `library` wird `bibliothek` und so weiter, Tabelle im Abschnitt „Neue Namen der Ordner im Datenordner“).

   Ist die Kopie verschlüsselt, fragt es nach dem Passwort (oder dem Wiederherstellungscode) der Sicherungen. Ohne Terminal setzt du `-e LAYERHOLM_BACKUP_PASSWORD=…` hinter `--no-deps`. Ohne Passwort ändert es nichts.

   **Löschfrist von Hand:** Die vorige Fassung löscht `vorher-rueckweg-*.db` und `vorher-update-*.db` nicht nach 90 Tagen von selbst, die Dateien enthalten auch Daten von Gästen. Lösche sie nach 90 Tagen: `find data/backups -maxdepth 1 \( -name 'vorher-update-*' -o -name 'vorher-rueckweg-*' \) -mtime +90 -delete`.

   ```bash
   docker compose run --rm --no-deps -e GATEWAY_ENABLED=0 layerholm node /app/lib/db/names-rollback.js --data /data --previous /tmp --yes
   ```

   Eine ältere Fassung kennt nur die alten Schalter `--vorige`, `--pruefen` und `--ja`. In der neuen gelten sie weiter und melden dann den neuen Namen. Brauchst du sie, weil das Abbild `layerholm` schon die alte Fassung ist: Ältere Fassungen kennen nur diese Namen.

   **Danach kein weiteres `docker compose run` mit dem neuen Abbild.** Der Start des neuen Abbilds benennt die Ordner im Datenordner wieder auf die neuen Namen, auch bei `run`. Ein Befehl nach diesem Schritt macht die Rückbenennung rückgängig, und die vorige Fassung legt dann leere alte Ordner neben die vollen neuen an.

5. Benenne den Ordner der Gast-Pforte zurück, wenn es ihn gibt (am Rechner, nicht im Container; das Werkzeug fasst ihn nicht an, weil er dem Benutzer `pforte` gehört). Der Ordner liegt in deinem Datenordner (Compose: `./data` oder `./daten`):

   ```bash
   mv data/gateway data/pforte
   ```

   Gibt es `data/pforte` schon, weil die vorige Fassung bereits einmal lief, benenne diesen Ordner zuerst um (`mv data/pforte data/pforte-leer`). Sonst landet `data/gateway` darin, und die Pforte startet ohne deine Gäste.

6. Setze das Abbild zurück und starte:

   ```bash
   docker tag layerholm:vorige ghcr.io/layerholm/layerholm:latest
   docker compose up -d --no-build --force-recreate
   ```

Hast du das Abbild schon zurückgesetzt und die vorige Fassung gestartet, ohne diese Schritte: Halte sie an, starte wieder das neue Abbild (es räumt die leeren alten Tabellen weg und legt gefüllte als `…_aside_<Datum>` beiseite, es geht nichts verloren) und gehe dann den Weg oben. Auch hier gilt für die Datenbank: *Stand vorher*.

## API-Schlüssel nach einem Rückweg

**API-Schlüssel nach einem Rückweg:** Neue API-Schlüssel beginnen mit `lh_`. Fassungen vor dem 23.12.2026 kennen sie nicht, Schlüssel mit `ds_` gelten in beiden. Hast du dich erst mit der neuen Fassung angemeldet, meldest du dich nach dem Rückweg neu an.
