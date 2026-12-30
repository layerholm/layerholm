// German names of record fields and settings, as the forms call them. Error messages name a field by these, never by its internal key (p14c M6).

/** @type {Record<string, string>} */
const LABELS = {
  // number fields of records (lib/db/table-numbers.js)
  weight_g: 'Rollengewicht (g)', remaining_g: 'Restgewicht (g)', tare_g: 'Leerspule (g)', list_price: 'Listenpreis', reel_id: 'Spule',
  size: 'Düsengröße', tool_slot: 'Werkzeug', slot_compartment: 'Fach', printer_id: 'Drucker', qty: 'Anzahl', prio: 'Wichtigkeit',
  group_id: 'Projektordner', price: 'Preis', target_price: 'Zielpreis', sort: 'Reihenfolge', capacity: 'Kapazität', parent_id: 'Übergeordneter Lagerort',
  product_store: 'Art des Lagerorts',
  parent_slots: 'Belegte Plätze', slots: 'Plätze', lifetime_hours: 'Lebensdauer (Stunden)', power_w: 'Leistung (Watt)', margin_pct: 'Aufschlag (%)',
  quote_qty: 'Stückzahl', quote_labor_h: 'Eigene Arbeit (h)', quote_rate: 'Stundensatz', quote_extra: 'Extras', quote_vat: 'MwSt. (%)',
  quote_round: 'Aufrunden', quote_packaging: 'Verpackung', customer_id: 'Kunde', project_id: 'Projekt', vat_pct: 'MwSt. (%)',
  // dates
  purchase_date: 'Kaufdatum', opened_at: 'Angebrochen am', emptied_at: 'Aufgebraucht am', dried_at: 'Getrocknet am', missing_at: 'Vermisst seit',
  unpacked_at: 'Ausgepackt am', airtight_since: 'Luftdicht seit', airtight_days: 'Tage luftdicht',
  airtight_base: 'Stichtag luftdicht', lent_at: 'Verliehen am', lent_until: 'Verliehen bis', retired_at: 'Ausgemustert am',
  date: 'Datum', warranty_until: 'Garantie bis', due_date: 'Liefertermin', price_agreed: 'Vereinbarter Preis',
  // texts and other record fields
  name: 'Name', manufacturer: 'Hersteller', material: 'Material', color: 'Farbe', color_hex: 'Farbcode', shop: 'Händler', location: 'Lagerort',
  status: 'Status', notes: 'Notizen', note: 'Notiz', description: 'Beschreibung', category: 'Kategorie', lot: 'Charge', lent_to: 'Verliehen an',
  missing_prev: 'Stand vor dem Vermissen', nozzle_type: 'Düsenart', flow: 'Durchfluss', serial: 'Seriennummer', order_no: 'Bestellnummer',
  kind: 'Art', url: 'Link', url2: 'Zweiter Link', type: 'Typ', only_status: 'Nur dieser Stand', materials: 'Materialien',
  custom_kind: 'Eigene Art', custom_kinds: 'Eigene Arten', quote_basis: 'Grundlage',
  quote_for: 'Angebot für', quote_channel: 'Verkaufskanal', stage: 'Schritt', person: 'Person', handover: 'Übergabe', contact: 'Kontakt',
  address: 'Anschrift', contact_person: 'Ansprechperson', street: 'Straße', zip: 'PLZ', city: 'Ort', country: 'Land', email: 'E-Mail', phone: 'Telefon',
  vat_id: 'USt-IdNr.', buyer_ref: 'Leitweg-ID', customer_type: 'Kundenart', pack_qty: 'Rollen je Packung', pack_qty2: 'Rollen je Packung (zweiter Link)',
  energy_wh: 'Strom gesamt', grid_wh: 'Strom aus dem Netz',
  // settings
  gateway_guest_delete: 'Selbstlöschung im Gast-Zugang', gateway_delete_days: 'Löschfrist des Gast-Zugangs (Tage)', gateway_ip_days: 'Internetadressen (Tage)',
  gateway_delete_queue: 'Warteschlange mit löschen', gateway_rebuild_auto: 'Automatisch wiederherstellen',
  power_price: 'Strompreis', power_price_mode: 'Art des Strompreises', power_windows: 'Zeitfenster', ha_price_entity: 'Sensor für den Strompreis',
  consumables_default_per_h: 'Verschleiß je Druckstunde', consumables_min_hours: 'Verschleiß ab so vielen Druckstunden',
  failure_markup_pct: 'Aufschlag für Fehldrucke (%)', default_margin_pct: 'Aufschlag (%)', quote_hourly_rate: 'Stundensatz',
  quote_vat_pct: 'MwSt. (%)', quiet_hours: 'Ruhezeiten', pv_window: 'Sonnenfenster', default_shipping: 'Versand',
  extra_shipping: 'Zusätzlicher Versand', price_check_hours: 'Preise prüfen alle … Stunden',
  price_check_enabled: 'Preise automatisch prüfen', price_ki: 'KI bei der Preisprüfung', hygroscopic: 'Feuchteempfindliche Materialien',
  hot_dry_materials: 'Materialien zum heißen Trocknen', ams_hum_max: 'Warnen ab Feuchte (%)', printer_snapshot: 'Druckerbild speichern',
  printer_live: 'Livebild', printer_fetch: 'Druckdateien vom Drucker holen', camera_gate: 'Kamera am Gast-Zugang', camera_gap_s: 'Abstand der Kamerabilder',
  auto_book: 'Automatisch abbuchen', rfid_autocreate: 'RFID-Rollen automatisch anlegen', pv_enabled: 'Solarstrom', feed_in_price: 'Einspeisevergütung',
  ha_grid_invert: 'Netzwert umdrehen', ha_url: 'Adresse von Home Assistant', ha_grid_entity: 'Sensor für den Netzbezug', fritz_host: 'Adresse der FRITZ!Box',
  fritz_user: 'Benutzer der FRITZ!Box', storage_min_free_mb: 'Mindestens frei (MB)', storage_warn_free_mb: 'Warnen unter (MB)',
  storage_archive_max_mb: 'Archiv höchstens (MB)', biz_name: 'Name', biz_address: 'Anschrift', biz_contact: 'Kontakt', biz_footer: 'Fußzeile',
  biz_logo: 'Logo', biz_owner: 'Inhaber', biz_street: 'Straße', biz_zip: 'PLZ', biz_city: 'Ort', biz_country: 'Land', biz_email: 'E-Mail',
  biz_phone: 'Telefon', biz_web: 'Webseite', biz_taxno: 'Steuernummer', biz_vatid: 'USt-IdNr.', biz_small: 'Kleinunternehmer', biz_iban: 'IBAN',
  biz_bic: 'BIC', biz_bank: 'Bank', biz_holder: 'Kontoinhaber', biz_register: 'Registereintrag', biz_pay_days: 'Zahlungsziel (Tage)',
  vat_rates: 'Steuersätze', timelapse_interval: 'Bild alle … Sekunden', timelapse_keep_days: 'Videos behalten (Tage)', einvoice_format: 'Format der E-Rechnung',
  mail_templates: 'Textbausteine für E-Mails', sales_channels: 'Verkaufskanäle', cal_max_orders: 'Projekte je Tag (höchstens)',
  cal_hours: 'Druckstunden je Drucker und Tag', heat_warn_count: 'Warnen ab so vielen Druckern', heat_warn_watts: 'Warnen ab so vielen Watt',
  dun_days: 'Tage bis zur Mahnung', dun_fees: 'Mahngebühren', dun_pay_days: 'Neue Zahlungsfrist (Tage)', dun_flat_fee: 'Pauschale für Firma und Behörde',
  drying_weeks: 'Trocknen nach … Wochen', backup_keep_days: 'Sicherungen behalten (Tage)', multicolor_name: 'Name der Mehrfarb-Einheit',
  shelf_days: 'Ladenhüter nach … Tagen', time_zone: 'Zeitzone',
  shop_lead_days: 'Lieferzeiten der Händler', order_lead_days: 'Vorlauf für Nachbestellungen (Tage)', guest_privacy_contact: 'Kontakt für Datenschutzfragen',
  guest_customers: 'Gäste sind auch Kunden', guest_imprint: 'Impressum', guest_privacy_policy: 'Datenschutzerklärung',
  gateway_guest_address: 'Adresse des Gast-Zugangs', material_help: 'Material-Erklärungen', style_default: 'Aussehen für alle',
};

/** German name of a field or setting; a text without an entry stays as it is. @param {string} field @returns {string} */
export const fieldLabel = (field) => (Object.hasOwn(LABELS, field) ? LABELS[field] : field);
