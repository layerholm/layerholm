// Where a person's name can sit in the database, and why the other text columns are left alone (used by name-search.js).
// Every text column of the app database is in NAMED_FIELDS or in EXEMPT_COLUMNS; tests/name-search-columns-test.mjs turns red for a new one.
//
// Modes of a field:
//   clear  replace the name; a value that is only the name is emptied
//   keep   replace the name; the value stays filled (NOT NULL or needed as a title)
//   json   replace the name in the text values of a JSON field (keys and numbers stay); unreadable JSON counts as plain text
//   show   only shown in the search, never changed: it is linked to other data, a file name, or has its own way of deletion

/** @typedef {'clear'|'keep'|'json'|'show'} FieldMode */
/**
 * @typedef {object} NameField
 * @property {string} table
 * @property {string} column
 * @property {string} title shown to the admin
 * @property {string} label column shown before the value
 * @property {FieldMode} mode
 * @property {string} [where] fixed condition that limits the rows
 */

/** [table, column, title, label, mode, where] */
const ROWS = [
  ['prints', 'name', 'Druck: Name', 'date', 'keep'],
  ['prints', 'person', 'Druck: für wen', 'name', 'clear'],
  ['prints', 'notes', 'Druck: Notiz', 'name', 'clear'],
  ['prints', 'fail_reason', 'Druck: Grund des Fehldrucks', 'name', 'clear'],
  ['prints', 'file_name', 'Druck: Dateiname', 'name', 'show'],
  // open jobs are found again by their name; lib/printing/job-resume.js reads the replaced name as a gap
  ['printer_jobs', 'name', 'Druck vom Drucker', 'started_at', 'keep'],
  ['printer_jobs', 'file_name', 'Druck vom Drucker: Dateiname', 'name', 'show'],
  ['planned_prints', 'name', 'Warteschlange: Name', 'created_at', 'keep'],
  ['planned_prints', 'hints', 'Warteschlange: Hinweise', 'name', 'json'],
  ['planned_prints', 'file', 'Warteschlange: Dateiname', 'name', 'show'],
  ['planned_prints', 'piece_texts', 'Warteschlange: Texte je Stück', 'name', 'json'],
  ['printfile_archived', 'name', 'Druckdatei im Archiv', 'archived_at', 'show'],
  ['projects', 'person', 'Projekt: für wen', 'name', 'clear'],
  ['projects', 'notes', 'Projekt: Notiz', 'name', 'clear'],
  ['projects', 'name', 'Projekt: Name', 'name', 'keep'],
  ['projects', 'quote_for', 'Projekt: Angebot für', 'name', 'clear'],
  ['projects', 'quote_basis', 'Projekt: Kalkulation', 'name', 'json'],
  ['test_project_state', 'old_value', 'Testmodus: früherer Stand', 'col', 'keep'],
  ['test_project_state', 'new_value', 'Testmodus: Stand im Test', 'col', 'keep'],
  ['project_slips', 'carrier', 'Auftragszettel: Versand mit', 'created_at', 'clear'],
  ['project_slips', 'tracking_no', 'Auftragszettel: Sendungsnummer', 'created_at', 'clear'],
  ['slip_steps', 'name', 'Auftragszettel: Schritt', 'kind', 'keep'],
  ['products', 'name', 'Fertiges Teil: Name', 'created_at', 'keep'],
  ['products', 'note', 'Fertiges Teil: Notiz', 'name', 'clear'],
  ['product_variants', 'name', 'Fertiges Teil: Ausführung', 'sku', 'keep'],
  ['product_parts', 'name', 'Fertiges Teil: Einzelteil', 'name', 'keep'],
  ['product_moves', 'note', 'Fertiges Teil: Notiz zur Buchung', 'date', 'clear'],
  ['project_offers', 'doc', 'Freigegebenes Angebot: Positionen', 'released_at', 'json'],
  ['project_offers', 'answer_name', 'Angebot beantwortet von', 'answered_at', 'clear'],
  ['project_offers', 'answer_message', 'Nachricht zum Angebot', 'answered_at', 'clear'],
  ['project_work_steps', 'name', 'Arbeitsschritt', 'position', 'keep'],
  ['markets', 'name', 'Markt: Name', 'date', 'keep'],
  ['market_items', 'name', 'Markt: eingepacktes Teil', 'qty', 'keep'],
  ['quote_photos', 'caption', 'Angebotsfoto: Beschriftung', 'project_id', 'keep'],
  ['overhead_contributions', 'person', 'Unkosten: Person', 'date', 'clear'],
  ['overhead_contributions', 'note', 'Unkosten: Notiz', 'date', 'clear'],
  ['expenses', 'description', 'Ausgabe: Beschreibung', 'date', 'keep'],
  ['expenses', 'notes', 'Ausgabe: Notiz', 'date', 'clear'],
  ['purchases', 'notes', 'Einkauf: Notiz', 'date', 'clear'],
  ['payments', 'note', 'Zahlung: Notiz', 'date', 'clear'],
  ['incoming', 'note', 'Unterwegs: Notiz', 'date', 'clear'],
  ['incoming', 'draft', 'Unterwegs: Positionen', 'date', 'json'],
  ['shopping', 'description', 'Einkaufszettel: Beschreibung', 'created_at', 'clear'],
  ['shopping', 'notes', 'Einkaufszettel: Notiz', 'created_at', 'clear'],
  ['shop_groups', 'name', 'Sammelbestellung: Name', 'created_at', 'keep'],
  ['shop_groups', 'notes', 'Sammelbestellung: Notiz', 'name', 'clear'],
  ['spools', 'lent_to', 'Rolle: verliehen an', 'color', 'clear'],
  ['spools', 'notes', 'Rolle: Notiz', 'color', 'clear'],
  ['spools', 'extra', 'Rolle: eigene Felder', 'color', 'json'],
  ['spools', 'location', 'Rolle: Lagerort', 'color', 'show'],
  ['sorts', 'notes', 'Steckbrief: Notiz', 'material', 'clear'],
  ['sorts', 'extra', 'Steckbrief: eigene Felder', 'material', 'json'],
  ['dry_log', 'note', 'Trocknen: Notiz', 'date', 'clear'],
  ['dry_log', 'place', 'Trocknen: Ort', 'date', 'show'],
  ['empty_spools', 'name', 'Leerspule: Name', 'manufacturer', 'keep'],
  ['empty_spools', 'notes', 'Leerspule: Notiz', 'name', 'clear'],
  ['empty_spools', 'location', 'Leerspule: Lagerort', 'name', 'show'],
  ['empty_spool_log', 'reason', 'Leerspule: Grund', 'date', 'clear'],
  ['hotends', 'name', 'Hotend: Name', 'purchase_date', 'keep'],
  ['hotends', 'notes', 'Hotend: Notiz', 'name', 'clear'],
  ['hotends', 'location', 'Hotend: Lagerort', 'name', 'show'],
  ['plates', 'name', 'Druckplatte: Name', 'purchase_date', 'keep'],
  ['plates', 'notes', 'Druckplatte: Notiz', 'name', 'clear'],
  ['parts', 'name', 'Kleinteil: Name', 'category', 'keep'],
  ['parts', 'note', 'Kleinteil: Notiz', 'name', 'clear'],
  ['parts', 'location', 'Kleinteil: Lagerort', 'name', 'show'],
  ['parts_log', 'reason', 'Kleinteil: Grund', 'ts', 'clear'],
  ['accessory_stock', 'note', 'Zubehör: Notiz', 'updated_at', 'clear'],
  ['accessory_stock', 'location', 'Zubehör: Lagerort', 'updated_at', 'show'],
  ['calib', 'label', 'Kalibrierung: Bezeichnung', 'updated_at', 'clear'],
  ['calib', 'note', 'Kalibrierung: Notiz', 'updated_at', 'clear'],
  ['inventories', 'notes', 'Inventur: Notiz', 'date', 'clear'],
  ['inventories', 'location', 'Inventur: Lagerort', 'date', 'show'],
  ['locations', 'name', 'Lagerort: Name', 'created_at', 'show'],
  ['own_kinds', 'name', 'Eigene Art: Name', 'created_at', 'show'],
  ['printers', 'name', 'Drucker: Name', 'model', 'show'],
  ['printers', 'notes', 'Drucker: Notiz', 'name', 'clear'],
  ['printers', 'lock_reason', 'Drucker: Grund der Sperre', 'name', 'clear'],
  // short labels beside entity ids of Home Assistant: a replaced name would break the id, so the search only shows it
  ['printers', 'ha_sensors', 'Drucker: Sensoren', 'name', 'show'],
  ['ams_units', 'name', 'Einheit am Drucker: Name', 'created_at', 'show'],
  ['maint_tasks', 'title', 'Wartung: Aufgabe', 'created_at', 'keep'],
  ['maint_tasks', 'notes', 'Wartung: Notiz', 'title', 'clear'],
  ['maint_log', 'title', 'Wartung: erledigt', 'done_at', 'keep'],
  ['maint_log', 'note', 'Wartung: Vermerk', 'done_at', 'clear'],
  ['repairs', 'title', 'Reparatur: Titel', 'opened_at', 'keep'],
  ['repairs', 'description', 'Reparatur: Beschreibung', 'title', 'clear'],
  ['repairs', 'device_name', 'Reparatur: Gerät', 'title', 'keep'],
  ['repairs', 'parts', 'Reparatur: Teile', 'title', 'json'],
  ['repair_log', 'note', 'Reparatur: Verlauf', 'ts', 'clear'],
  ['models', 'name', 'Bibliothek: Name', 'created_at', 'keep'],
  ['models', 'tags', 'Bibliothek: Schlagwörter', 'name', 'clear'],
  ['models', 'notes', 'Bibliothek: Notiz', 'name', 'clear'],
  ['models', 'designer', 'Bibliothek: Entwurf von', 'name', 'clear'],
  ['models', 'file', 'Bibliothek: Datei', 'name', 'show'],
  ['models', 'folder', 'Bibliothek: Ordner', 'name', 'show'],
  ['models', 'ext_path', 'Bibliothek: Pfad', 'name', 'show'],
  ['lib_sources', 'path', 'Bibliothek: Quellordner', 'created_at', 'show'],
  ['lib_sources', 'folder', 'Bibliothek: Zielordner', 'created_at', 'show'],
  ['model_profiles', 'name', 'Modellprofil: Name', 'updated_at', 'show'],
  ['model_profiles', 'notes', 'Modellprofil: Notiz', 'name', 'clear'],
  ['filament_profiles', 'name', 'Slicer-Profil: Name', 'imported_at', 'show'],
  ['nfc_tags', 'label', 'NFC-Aufkleber: Bezeichnung', 'created_at', 'clear'],
  ['scale_log', 'note', 'Waage: Notiz', 'ts', 'clear'],
  ['api_keys', 'name', 'API-Schlüssel: Name', 'created_at', 'keep'],
  ['webhooks', 'name', 'Webhook: Name', 'created_at', 'keep'],
  ['auth_assistant_grants', 'client_name', 'Verbundener Assistent: Name', 'created_at', 'keep'],
  ['ai_jobs', 'name', 'Bestellmail: Titel', 'created_at', 'keep'],
  ['ai_jobs', 'mail', 'Bestellmail: Text', 'created_at', 'keep'],
  ['ai_jobs', 'result', 'Bestellmail: erkannte Daten', 'created_at', 'json'],
  ['app_log', 'text', 'Protokoll', 'ts', 'keep'],
  ['job_events', 'title', 'Druckverlauf: Meldung', 'ts', 'keep'],
  ['job_events', 'text', 'Druckverlauf: Text', 'ts', 'clear'],
  ['notify_queue', 'msg', 'Wartende Meldung', 'ts', 'json'],
  ['alert_state', 'value', 'Wartende Meldung', 'key', 'json', "key GLOB 'resend:*' OR key GLOB 'hook:*'"],
  // own ways of deletion (customers: anonymize; guests and accounts: delete) or a copy that expires: only shown
  ['customers', 'name', 'Kunde (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'contact', 'Kunde: Kontakt (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'contact_person', 'Kunde: Ansprechperson (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'address', 'Kunde: Anschrift (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'street', 'Kunde: Straße (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'city', 'Kunde: Ort (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'email', 'Kunde: E-Mail (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'phone', 'Kunde: Telefon (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['customers', 'notes', 'Kunde: Notiz (Anonymisieren beim Kunden)', 'customer_no', 'show'],
  ['users', 'name', 'Benutzerkonto', 'role', 'show'],
  ['wishes', 'user_name', 'Druckwunsch: von', 'title', 'show'],
  ['wishes', 'title', 'Druckwunsch: Titel', 'created_at', 'show'],
  ['wishes', 'note', 'Druckwunsch: Beschreibung', 'title', 'show'],
  ['wishes', 'answer', 'Druckwunsch: Antwort', 'title', 'show'],
  ['wishes', 'guest_reply', 'Druckwunsch: Rückmeldung', 'title', 'show'],
  ['wishes', 'reject_reason', 'Druckwunsch: Ablehnung', 'title', 'show'],
  ['wish_messages', 'text', 'Druckwunsch: Nachricht', 'created_at', 'show'],
  ['trash', 'label', 'Papierkorb', 'created_at', 'show'],
  ['trash', 'data', 'Papierkorb: Inhalt', 'label', 'show'],
];

/** @type {NameField[]} */
export const NAMED_FIELDS = ROWS.map(([table, column, title, label, mode, where]) => ({ table, column, title, label, mode: /** @type {FieldMode} */ (mode), where }));

/**
 * Columns that hold the name of one app account as their own value: deleting the account replaces it (lib/auth/account-name.js).
 * @type {Array<[string, string]>}
 */
export const ACCOUNT_NAME_COLUMNS = [['printers', 'notes_by'], ['printers', 'locked_by'], ['repairs', 'created_by'], ['repair_log', 'user'],
  ['slip_steps', 'done_by'], ['gateway_reset_links', 'created_by']];

/** Columns with an account name that stays: the app log (own deadline) and dunning notices (retention duty). @type {Array<[string, string]>} */
export const ACCOUNT_NAME_KEPT = [['app_log', 'user'], ['dunnings', 'created_by']];

/**
 * Columns that hold the name of a guest, customer or other person as their own value: what deleting that person does with them.
 * 'cleared' = emptied or replaced for the projects of the guest or customer; 'row' = the whole row goes; 'hand' = only the name search finds it.
 * @type {Record<string, { guest: 'cleared'|'row'|'hand', customer: 'cleared'|'hand' }>}
 */
export const PERSON_NAME_COLUMNS = {
  'prints.person': { guest: 'cleared', customer: 'cleared' },
  'projects.person': { guest: 'cleared', customer: 'cleared' },
  'projects.quote_for': { guest: 'cleared', customer: 'cleared' },
  'overhead_contributions.person': { guest: 'cleared', customer: 'cleared' },
  'wishes.user_name': { guest: 'row', customer: 'hand' },
  'spools.lent_to': { guest: 'hand', customer: 'hand' },
  'models.designer': { guest: 'hand', customer: 'hand' },
};

/**
 * Text columns that are deliberately left out, by reason ("table.column", "table.*" = every column of the table).
 * @type {Record<string, string>}
 */
export const EXEMPT_COLUMNS = {
  'retention duty: issued documents and their copies stay unchanged': 'invoices.* invoice_logos.* invoice_numbers_issued.* receipt_archive_files.* '
    + 'purchase_receipt_docs.* purchase_receipt_devices.* dunnings.* projects.invoice_no projects.invoice_date projects.invoice_data',
  'guest portal data, removed with the guest account': 'gateway_guests.* gateway_deletion.* gateway_deletion_log.* gateway_block_pending.* gateway_delete_pending.* '
    + 'gateway_delete_times.* gateway_inquiry_open.* gateway_wish_ref.* gateway_files.* gateway_deleted.* gateway_reset_links.* wish_images.* wish_parts.* wish_traces.* '
    + 'wishes.link wishes.color wishes.color_hex wishes.material wishes.status wishes.created_at wishes.updated_at wishes.public_token wishes.photo wishes.purpose '
    + 'wishes.guest_reply_at wishes.guest_hint wishes.more_colors wishes.wanted_by wishes.file_name wishes.file_state wishes.file_note wishes.file_kind '
    + 'wish_messages.sender wish_messages.created_at wish_messages.kind',
  'account data and sign-in': 'users.pass users.role users.rights users.created_at users.last_login users.totp_secret users.totp_pending users.recovery users.blocked_at '
    + 'users.extended_at sessions.* passkeys.* app_log.user printers.locked_by printers.notes_by repairs.created_by repair_log.user '
    + 'slip_steps.done_by auth_assistant_clients.client_id auth_assistant_clients.name auth_assistant_clients.redirect_uris auth_assistant_clients.touched_at '
    + 'auth_assistant_grants.client_id '
    + 'auth_assistant_grants.redirect_host auth_assistant_grants.pass_mark auth_assistant_grants.scope auth_assistant_grants.resource '
    + 'auth_assistant_grants.created_at auth_assistant_grants.access_hash auth_assistant_grants.refresh_hash auth_assistant_spent.*',
  'the workshop\'s own settings and state, no names of others': 'settings.* demo_meta.* demo_rows.* power_log.* power_log_rev.* power_meter.* power_price_log.* alert_state.key',
  'numbers and fingerprints of imported shop orders, no name of a buyer': 'shop_orders.*',
  'fixed choices of the app (with or without VAT) and the undo list of the bulk change': 'spools.vat_mode hotends.vat_mode expenses.vat_mode '
    + 'shopping.vat_mode parts.vat_mode printers.vat_mode purchases.shipping_vat_mode vat_undo.*',
  'dates, times and states': 'printers.notes_at printers.notes_done printers.ip_before printers.ip_moved_at printers.ip_found printers.ip_found_why '
    + 'accessory_stock.state accessory_stock.updated_at print_items.waste_source queue_ticks.planned_created queue_ticks.at print_reprints.planned_created '
    + 'print_reprints.at products.created_at product_moves.kind product_moves.date product_moves.created_at product_transfers.date product_transfers.created_at '
    + 'markets.date markets.closed_at markets.booked_on markets.created_at '
    + 'project_slips.created_at project_slips.shipped_on slip_steps.kind slip_steps.done_at '
    + 'ai_jobs.status ai_jobs.created_at ai_jobs.started_at ai_jobs.finished_at '
    + 'ai_jobs.retry_at app_log.ts app_log.level app_log.area dry_log.date dry_log.source dry_log.created_at expenses.date expenses.created_at expenses.warranty_until '
    + 'inventories.date inventories.created_at incoming.created_at incoming.date incoming.expected job_events.ts job_events.kind job_events.key maint_log.done_at '
    + 'maint_tasks.last_done_at maint_tasks.created_at maint_tasks.hms_due maint_tasks.hms_at notify_queue.ts notify_queue.type overhead_contributions.date '
    + 'overhead_contributions.created_at parts.created_at parts.updated_at parts_log.ts payments.date payments.method payments.created_at planned_prints.created_at '
    + 'planned_prints.fetched_at planned_prints.parts_used_at printer_jobs.state printer_jobs.started_at printer_jobs.ended_at printer_jobs.created_at '
    + 'printer_jobs.seen_at printers.purchase_date printers.created_at printers.locked_at prints.date prints.created_at prints.mark projects.created_at projects.due_date '
    + 'projects.stage projects.stage_before_finish projects.paid_at projects.handover projects.quote_channel projects.paid_channel '
    + 'purchases.date purchases.created_at repairs.status '
    + 'repairs.device_kind repairs.opened_at repairs.closed_at repair_log.ts repair_log.status usage_log.date usage_log.source usage_log.created_at '
    + 'test_project_state.col trash.created_at trash.kind trash.restored_at quote_photos.created_at quote_photos.image spool_photos.* webhooks.created_at '
    + 'webhooks.last_at webhooks.last_status api_keys.created_at api_keys.last_used customers.created_at dunnings.date humidity_log.ts scale_log.ts '
    + 'shop_groups.created_at project_offers.released_at project_offers.valid_until project_offers.state '
    + 'project_offers.answered_at project_offers.seen_at printfile_archived.archived_at calib.updated_at ai_jobs.source ai_jobs.error ai_jobs.stats spoolman_job_use.jobs',
  'keys, codes, addresses and identifiers of devices and files': 'spool_moves.at spool_moves.way ai_alias.* api_keys.hash api_keys.prefix api_keys.rights '
    + 'ams_units.type ams_units.created_at '
    + 'ams_units.serial printers.model printers.ip printers.serial printers.code printers.iface printers.login printers.track_switch printers.camera_url '
    + 'printer_jobs.task_key printer_jobs.file_error printer_jobs.color_log printer_jobs.tray_log '
    + 'printer_jobs.booking printer_jobs.book_reason printer_jobs.timelapse prints.hotend_ids '
    + 'prints.photo prints.thumb prints.timelapse projects.public_token customers.customer_no customers.customer_type customers.zip customers.country '
    + 'customers.vat_id customers.buyer_ref nfc_tags.uid nfc_tags.kind nfc_tags.ref nfc_tags.created_at nfc_tags.last_seen loc_sensors.entity scale_log.uid '
    + 'scale_log.url webhooks.url webhooks.events webhooks.secret maint_tasks.link repairs.ticket_no repairs.ticket_url label_map.code label_prints.* '
    + 'sort_codes.code calib.kind calib.sort_key calib.nozzle parts.unit parts.url models.kind models.source_url models.bbox models.created_at models.license '
    + 'models.profile models.mw_profile_id product_variants.color_hex '
    + 'product_variants.sku product_moves.invoice_no lib_sources.last_scan lib_sources.last_error lib_sources.created_at',
  'master data about filament, parts and shops (no persons)': 'shop_item_map.* hotends.manufacturer hotends.nozzle_type hotends.flow hotends.purchase_date hotends.shop '
    + 'hotends.status hotends.retired_at hotends.created_at hotends.serial hotends.missing plates.type plates.purchase_date plates.shop plates.created_at plates.color '
    + 'plates.size plates.other_printers spools.manufacturer spools.material spools.color spools.purchase_date spools.shop '
    + 'spools.status spools.opened_at spools.emptied_at spools.created_at '
    + 'spools.color_hex spools.more_colors spools.unpacked_at spools.airtight_since spools.airtight_base spools.dried_at spools.lot '
    + 'spools.lent_at spools.lent_until spools.rfid '
    + 'spools.missing_at sorts.manufacturer sorts.material sorts.color sorts.nozzle_temp sorts.bed_temp sorts.plate sorts.flow_ratio sorts.k_value '
    + 'sorts.studio_profile sort_codes.manufacturer sort_codes.material sort_codes.color sort_codes.created_at sort_tags.* spool_tare.* spool_tare_size.* '
    + 'filament_profiles.vendor filament_profiles.type filament_profiles.color filament_profiles.inherits filament_profiles.imported_at filament_profiles.raw '
    + 'filament_profiles.source model_profiles.sort model_profiles.plate model_profiles.nozzle_temp model_profiles.bed_temp model_profiles.updated_at '
    + 'empty_spools.manufacturer empty_spools.created_at empty_spool_log.date empty_spool_log.created_at parts.category expenses.category expenses.shop '
    + 'expenses.order_no purchases.shop purchases.order_no incoming.shop incoming.order_no locations.only_status locations.materials '
    + 'locations.custom_kinds locations.created_at locations.desiccant locations.desiccant_at ams_units.desiccant ams_units.desiccant_at '
    + 'own_kinds.created_at '
    + 'planned_prints.filaments print_items.label price_history.date shop_links.url shop_links.title shop_links.gtin shop_links.error shop_links.checked_at '
    + 'shop_links.added_at shop_links.via shop_shipping.host shop_shipping.source shop_shipping.updated_at shopping.kind shopping.manufacturer shopping.material '
    + 'shopping.color shopping.url shopping.url2 shopping.shop2_error shopping.shop2_title shopping.shop_checked_at shopping.shop_error shopping.shop_tiers '
    + 'shopping.shop_title shopping.snooze_until shopping.created_at',
  'a copy of a location name, found and renamed under Lagerorte': 'spools.prev_location spools.missing_prev label_map.location '
    + 'spool_moves.location humidity_log.location loc_sensors.location',
};
