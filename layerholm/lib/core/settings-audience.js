// Core › settings: who gets which key of GET settings (and of the settings inside GET insights). Admins get all of them, secrets only
// as „…_set“. A key that stands in no list reaches admins only; tests/unit/settings-audience.test.mjs turns red for it.
import { onlyView } from './view-visibility.js';

/** Every signed-in role: what the pages of "Nur ansehen" need to show things. */
export const SETTINGS_EVERYONE = ['ams_hum_max', 'cal_hours', 'cal_max_orders', 'changelog_baseline', 'custom_fields', 'drying_weeks', 'heat_warn_count', 'heat_warn_watts',
  'hot_dry_materials', 'hygroscopic', 'invoice_test', 'material_help', 'material_help_default', 'multicolor_name', 'qr_base', 'quiet_hours', 'shelf_days',
  'style_default', 'time_zone', 'time_zone_active', 'ui', 'usage_type', 'vat_answered'];

/** "Werkstatt" too: money, sender and invoice details, addresses of devices, guests, backups and other operating data. */
export const SETTINGS_STAFF = [
  'ai_former_url_dropped', 'ai_model', 'ai_provider', 'ai_timeout', 'ai_url', 'ams_letters', 'auto_book', 'backup_keep_days', 'backup_media', 'backup_media_skipped', 'biz_address',
  'biz_bank', 'biz_bic', 'biz_city', 'biz_contact', 'biz_country', 'biz_email', 'biz_footer', 'biz_holder', 'biz_iban', 'biz_logo', 'biz_name', 'biz_owner',
  'biz_pay_days', 'biz_phone', 'biz_register', 'biz_small', 'biz_street', 'biz_taxno', 'biz_vatid', 'biz_web', 'biz_zip', 'camera_gap_s', 'camera_gate', 'color_alarms',
  'consumables_default_per_h', 'consumables_min_hours', 'customer_seq', 'default_margin_pct', 'default_shipping', 'dl_secret_set', 'dun_days', 'dun_fees',
  'dun_flat_fee', 'dun_pay_days', 'einvoice_format', 'external_access', 'abrasive_wear_cost',
  'abrasive_wear_maint', 'failure_markup_pct', 'feed_in_price', 'fritz_host', 'fritz_pass_set', 'fritz_user',
  'gateway_catalog', 'gateway_db_id', 'gateway_delete_days', 'gateway_delete_queue', 'gateway_emergency', 'gateway_emergency_open', 'gateway_emergency_since',
  'gateway_guest_address', 'gateway_guest_delete', 'gateway_ip_days', 'gateway_rebuild_auto', 'gateway_rebuild_report', 'gateway_reset_flag', 'guest_customers',
  'guest_imprint', 'guest_privacy_contact', 'guest_privacy_policy', 'ha_entity', 'ha_grid_entity', 'ha_grid_invert', 'ha_token_set', 'ha_url', 'idle_min', 'idle_off',
  'idle_off_min', 'label_printers', 'last_import', 'last_version', 'lib_dir', 'listen_scope', 'mail_templates', 'migr_tare_v1', 'names_aside', 'nas_after_migration',
  'ha_price_entity', 'order_lead_days', 'power_macs', 'power_map', 'power_price', 'power_price_mode', 'power_strips', 'power_windows', 'price_check_enabled',
  'price_vat_basis', 'price_vat_mode', 'price_vat_pct',
  'price_check_hours', 'price_ki',
  'printer_snapshot', 'pv_enabled', 'pv_window', 'quote_hourly_rate', 'quote_vat_pct', 'rfid_autocreate', 'sale_liability',
  'sales_channels', 'shop_lead_days', 'slip_steps','smtp_from', 'smtp_from_name', 'smtp_pass_set', 'smtp_pin', 'smtp_secure', 'smtp_user', 'status_light', 'storage_archive_max_mb',
  'storage_min_free_mb', 'storage_warn_free_mb', 'tasmota_relays_ok', 'tg_group_types', 'tg_name', 'timelapse_interval', 'timelapse_keep_days', 'update_marks',
  'update_request', 'update_setup_choice', 'update_state', 'vat_rates', 'vat_zero_chosen', 'wizard_open_since'];

/**
 * May this account read this setting?
 * @param {string} key
 * @param {{ role?: string }|null|undefined} me signed-in user; none = the server itself or the answer to an admin's change
 * @returns {boolean}
 */
export function settingFor(key, me) {
  if (!me || me.role === 'admin') return true;
  if (SETTINGS_EVERYONE.includes(key)) return true;
  return !onlyView(me) && SETTINGS_STAFF.includes(key);
}
