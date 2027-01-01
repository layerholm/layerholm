-- Snapshot of the app database (24.12.2026): the starting point of the upgrade test (tests/unit/app-schema-upgrade.test.mjs).
-- Existing statements are never edited. A new table is appended here as it is first released; a new column is not (the upgrade has to add it).
CREATE TABLE purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  shop TEXT,
  shipping REAL NOT NULL DEFAULT 0,
  shipping_distributed INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, order_no TEXT);
CREATE TABLE spools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  manufacturer TEXT NOT NULL,
  material TEXT NOT NULL,
  color TEXT,
  weight_g INTEGER NOT NULL DEFAULT 1000,
  price REAL NOT NULL DEFAULT 0,
  purchase_date TEXT,
  shop TEXT,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  opened_at TEXT,
  emptied_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, remaining_g INTEGER, color_hex TEXT, sealed INTEGER NOT NULL DEFAULT 0, unpacked_at TEXT, airtight_since TEXT, airtight_days INTEGER NOT NULL DEFAULT 0, airtight_base TEXT, tare_g INTEGER, cap_no INTEGER, list_price REAL, dried_at TEXT, extra TEXT, lot TEXT, lent_to TEXT, lent_at TEXT, lent_until TEXT, prev_location TEXT, ams_unit_id INTEGER, ams_slot INTEGER, is_sample INTEGER NOT NULL DEFAULT 0, missing_at TEXT, missing_prev TEXT, refill INTEGER NOT NULL DEFAULT 0, on_reel INTEGER NOT NULL DEFAULT 0, reel_id INTEGER, weigh_g REAL, rfid TEXT);
CREATE TABLE hotends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  manufacturer TEXT,
  name TEXT NOT NULL,
  nozzle_type TEXT,
  flow TEXT,
  size REAL,
  price REAL NOT NULL DEFAULT 0,
  purchase_date TEXT,
  shop TEXT,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'stock',
  retired_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, printer_id INTEGER, tool_slot INTEGER, changer INTEGER NOT NULL DEFAULT 0, slot_compartment INTEGER, serial TEXT, missing TEXT);
CREATE TABLE expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  shop TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL, counts_for_print INTEGER NOT NULL DEFAULT 0, warranty_until TEXT, order_no TEXT, printer_id INTEGER, pack_qty INTEGER NOT NULL DEFAULT 1, stock_into INTEGER, part_id INTEGER);
CREATE TABLE locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, is_dry INTEGER NOT NULL DEFAULT 0, capacity INTEGER, parent_id INTEGER, parent_slots INTEGER NOT NULL DEFAULT 1, only_status TEXT, materials TEXT, only_accessories INTEGER NOT NULL DEFAULT 0);
CREATE TABLE shopping (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'spool',
  manufacturer TEXT,
  material TEXT,
  color TEXT,
  description TEXT,
  qty INTEGER NOT NULL DEFAULT 1,
  url TEXT,
  price REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
, url2 TEXT, shop2_price REAL, shop2_list_price REAL, shop2_available INTEGER, shop2_error TEXT, shop2_title TEXT, wish INTEGER NOT NULL DEFAULT 0, shop2_prev_available INTEGER, shop_price REAL, shop_list_price REAL, shop_available INTEGER, prev_available INTEGER, shop_checked_at TEXT, shop_error TEXT, shop_tiers TEXT, shop_title TEXT, target_price REAL, snooze_until TEXT, dismissed_price REAL, prio INTEGER NOT NULL DEFAULT 3, refill INTEGER NOT NULL DEFAULT 0, group_id INTEGER, pack_qty INTEGER NOT NULL DEFAULT 1, pack_qty2 INTEGER NOT NULL DEFAULT 1);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE printers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL DEFAULT 0,
    purchase_date TEXT, lifetime_hours REAL NOT NULL DEFAULT 5000, power_w REAL NOT NULL DEFAULT 150,
    active INTEGER NOT NULL DEFAULT 1, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, model TEXT, ip TEXT, serial TEXT, code TEXT, live INTEGER NOT NULL DEFAULT 1, fetch INTEGER NOT NULL DEFAULT 1, iface TEXT, login TEXT, track_switch TEXT, lock_reason TEXT, locked_by TEXT, locked_at TEXT, camera_url TEXT);
CREATE TABLE plates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT, price REAL NOT NULL DEFAULT 0,
    purchase_date TEXT, shop TEXT, is_default INTEGER NOT NULL DEFAULT 0, retired INTEGER NOT NULL DEFAULT 0,
    notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, color TEXT, printer_id INTEGER, size TEXT);
CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, margin_pct REAL, notes TEXT,
    closed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, quote_qty INTEGER, quote_labor_h REAL, quote_rate REAL, quote_extra REAL, quote_vat REAL, quote_round REAL, quote_basis TEXT, quote_for TEXT, quote_channel TEXT, quote_packaging REAL, due_date TEXT, customer_id INTEGER, stage TEXT, price_agreed REAL, stage_before_finish TEXT, paid INTEGER NOT NULL DEFAULT 0, public_token TEXT, invoice_no TEXT, invoice_date TEXT, invoice_data TEXT, paid_at TEXT, person TEXT, handover TEXT, show_board INTEGER);
CREATE TABLE prints (
    id INTEGER PRIMARY KEY AUTOINCREMENT, printer_id INTEGER, name TEXT NOT NULL, date TEXT NOT NULL,
    duration_s INTEGER NOT NULL DEFAULT 0, success INTEGER NOT NULL DEFAULT 1, plate_id INTEGER,
    hotend_ids TEXT, project_id INTEGER, notes TEXT, grams REAL NOT NULL DEFAULT 0,
    cost_material REAL NOT NULL DEFAULT 0, cost_depreciation REAL NOT NULL DEFAULT 0,
    cost_consumables REAL NOT NULL DEFAULT 0, cost_power REAL NOT NULL DEFAULT 0,
    cost_markup REAL NOT NULL DEFAULT 0, cost_total REAL NOT NULL DEFAULT 0, file_name TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, energy_wh REAL, sale INTEGER NOT NULL DEFAULT 0, person TEXT, waste_pct REAL, parts_ok INTEGER, parts_total INTEGER, fail_reason TEXT, rating INTEGER, flawed INTEGER NOT NULL DEFAULT 0, planned_s INTEGER, review INTEGER NOT NULL DEFAULT 0, cost_parts REAL, photo TEXT, thumb TEXT, grid_wh REAL, timelapse TEXT);
CREATE TABLE print_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, print_id INTEGER NOT NULL REFERENCES prints(id) ON DELETE CASCADE,
    spool_id INTEGER, label TEXT, grams REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, deducted_g REAL);
CREATE TABLE usage_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, date TEXT NOT NULL,
    delta_g REAL NOT NULL, remaining_after REAL, source TEXT, print_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sorts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL COLLATE NOCASE, material TEXT NOT NULL COLLATE NOCASE,
    color TEXT NOT NULL COLLATE NOCASE DEFAULT '',
    min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT,
    studio_profile TEXT, notes TEXT, td REAL, lead_days INTEGER, density REAL, extra TEXT, UNIQUE (manufacturer, material, color));
CREATE TABLE ams_units (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'AMS 2 Pro',
    slots INTEGER NOT NULL DEFAULT 4, sort INTEGER NOT NULL DEFAULT 0, printer_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, serial TEXT);
CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE inventories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, location TEXT NOT NULL, date TEXT NOT NULL,
    expected INTEGER NOT NULL DEFAULT 0, found INTEGER NOT NULL DEFAULT 0, missing INTEGER NOT NULL DEFAULT 0,
    extra INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE spool_tare (manufacturer TEXT PRIMARY KEY COLLATE NOCASE, grams INTEGER NOT NULL);
CREATE TABLE label_prints (mount TEXT NOT NULL, code TEXT NOT NULL, printed_at TEXT NOT NULL, PRIMARY KEY (mount, code));
CREATE TABLE sort_codes (code TEXT PRIMARY KEY, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE label_map (code TEXT PRIMARY KEY COLLATE NOCASE, location TEXT NOT NULL);
CREATE TABLE printer_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, plate INTEGER,
    state TEXT NOT NULL, percent REAL, started_at TEXT NOT NULL, ended_at TEXT,
    file_name TEXT, file_error TEXT, print_id INTEGER, dismissed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, start_exact INTEGER NOT NULL DEFAULT 1, energy_start_wh REAL, energy_wh REAL, grid_wh REAL, metered_wh REAL, color_log TEXT, tray_log TEXT, printer_id INTEGER, book_reason TEXT, seen_at TEXT, end_unseen INTEGER NOT NULL DEFAULT 0, doubt INTEGER NOT NULL DEFAULT 0);
CREATE TABLE power_log (hour TEXT NOT NULL, key TEXT NOT NULL, role TEXT NOT NULL DEFAULT '',
    wh REAL NOT NULL DEFAULT 0, printing_wh REAL NOT NULL DEFAULT 0, grid_wh REAL, PRIMARY KEY (hour, key));
CREATE TABLE power_meter (key TEXT PRIMARY KEY, wh REAL NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact TEXT, address TEXT, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, contact_person TEXT, street TEXT, zip TEXT, city TEXT, country TEXT, email TEXT, phone TEXT, vat_id TEXT, buyer_ref TEXT, customer_no TEXT, is_test INTEGER, vat_pct REAL, customer_type TEXT NOT NULL DEFAULT 'private');
CREATE TABLE test_project_state (project_id INTEGER NOT NULL, col TEXT NOT NULL, old_value TEXT, new_value TEXT, PRIMARY KEY (project_id, col));
CREATE TABLE spool_tare_size (manufacturer TEXT NOT NULL COLLATE NOCASE, weight_g INTEGER NOT NULL,
    grams INTEGER NOT NULL, PRIMARY KEY (manufacturer, weight_g));
CREATE TABLE shop_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, prio INTEGER NOT NULL DEFAULT 3, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, type TEXT, msg TEXT NOT NULL);
CREATE TABLE planned_prints (
    id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT NOT NULL, plate INTEGER, duration_s INTEGER,
    filaments TEXT NOT NULL DEFAULT '[]', qty INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, hints TEXT, file TEXT, fetched_at TEXT, model_id INTEGER, priority INTEGER NOT NULL DEFAULT 0, position INTEGER, parts_used_at TEXT, wish_id INTEGER, wish_part_id INTEGER);
CREATE TABLE nfc_tags (
    uid TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen TEXT);
CREATE TABLE job_events (
    id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, text TEXT, key TEXT UNIQUE);
CREATE TABLE scale_log (
    id INTEGER PRIMARY KEY, ts TEXT NOT NULL, grams REAL NOT NULL, uid TEXT, url TEXT, spool_id INTEGER, booked INTEGER NOT NULL DEFAULT 0, note TEXT, net INTEGER);
CREATE TABLE printfile_archived (name TEXT PRIMARY KEY, size INTEGER NOT NULL, archived_at TEXT NOT NULL);
CREATE TABLE spool_photos (
    spool_id INTEGER PRIMARY KEY REFERENCES spools(id) ON DELETE CASCADE, image BLOB NOT NULL, bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE quote_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, caption TEXT NOT NULL DEFAULT '',
    image BLOB NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE power_log_rev (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);
CREATE TABLE accessory_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, expense_id INTEGER NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'stock', location TEXT, printer_id INTEGER, note TEXT, updated_at TEXT);
CREATE TABLE overhead_contributions (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, person TEXT,
    project_id INTEGER, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE purchase_receipt_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop TEXT, receipt_no TEXT, purchase_date TEXT, warranty_months INTEGER, total REAL,
  positions TEXT NOT NULL DEFAULT '[]', file TEXT, file_name TEXT, file_type TEXT, file_size INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE purchase_receipt_devices (
  receipt_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, amount REAL, position INTEGER, included INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, ref_id));
CREATE TABLE incoming (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  date TEXT, shop TEXT, order_no TEXT, total REAL, draft TEXT NOT NULL, note TEXT, expected TEXT);
CREATE TABLE invoice_numbers_issued (no TEXT PRIMARY KEY, issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, data TEXT NOT NULL, restored_at TEXT);
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'workshop', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_login TEXT, totp_secret TEXT, totp_pending TEXT, totp_last INTEGER, recovery TEXT, blocked_at TEXT, extended_at TEXT, permanent INTEGER NOT NULL DEFAULT 0, password_strong INTEGER);
CREATE TABLE sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, last_seen TEXT NOT NULL, agent TEXT, mfa INTEGER NOT NULL DEFAULT 0);
CREATE TABLE app_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, level TEXT NOT NULL,
    area TEXT, text TEXT NOT NULL, user TEXT);
CREATE TABLE price_history (
    shopping_id INTEGER NOT NULL, link INTEGER NOT NULL DEFAULT 1, date TEXT NOT NULL, price REAL NOT NULL, available INTEGER,
    PRIMARY KEY (shopping_id, link, date));
CREATE TABLE shop_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT, shopping_id INTEGER NOT NULL, url TEXT NOT NULL,
    price REAL, list_price REAL, available INTEGER, prev_available INTEGER, title TEXT, gtin TEXT, error TEXT,
    checked_at TEXT, added_at TEXT NOT NULL DEFAULT (datetime('now')), via TEXT, pack_qty INTEGER NOT NULL DEFAULT 1, UNIQUE (shopping_id, url));
CREATE TABLE shop_shipping (
    host TEXT PRIMARY KEY, cost REAL, free_from REAL, source TEXT NOT NULL DEFAULT 'auto', updated_at TEXT);
CREATE TABLE filament_profiles (
    name TEXT PRIMARY KEY, vendor TEXT, type TEXT, nozzle REAL, nozzle_min REAL, nozzle_max REAL, bed REAL,
    flow REAL, cost REAL, density REAL, color TEXT, max_vol REAL, inherits TEXT, imported_at TEXT NOT NULL, raw TEXT, source TEXT);
CREATE TABLE dry_log (id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, date TEXT NOT NULL, minutes INTEGER, temp INTEGER,
    source TEXT NOT NULL DEFAULT 'manual', place TEXT, wh REAL, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE empty_spools (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, name TEXT NOT NULL, size_g INTEGER NOT NULL DEFAULT 1000,
    reusable INTEGER NOT NULL DEFAULT 1, count INTEGER NOT NULL DEFAULT 0, location TEXT, auto_count INTEGER NOT NULL DEFAULT 1, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE empty_spool_log (id INTEGER PRIMARY KEY AUTOINCREMENT, empty_id INTEGER NOT NULL, date TEXT NOT NULL, delta INTEGER NOT NULL,
    reason TEXT, spool_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, amount REAL);
CREATE TABLE maint_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, printer_id INTEGER NOT NULL, title TEXT NOT NULL, every_hours REAL, every_days INTEGER,
    last_done_at TEXT, last_done_hours REAL, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, every_kg REAL, every_prints INTEGER, last_done_kg REAL, last_done_prints INTEGER, hms_due TEXT, hms_at TEXT, link TEXT, part_id INTEGER, part_qty REAL);
CREATE TABLE maint_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, printer_id INTEGER NOT NULL, title TEXT NOT NULL, done_at TEXT NOT NULL, hours REAL, note TEXT, kg REAL, prints INTEGER, cost REAL);
CREATE TABLE repairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device_kind TEXT NOT NULL, device_id INTEGER, device_name TEXT NOT NULL,
      title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'defective', warranty INTEGER,
      cost REAL, expense_id INTEGER, parts TEXT NOT NULL DEFAULT '[]',
      opened_at TEXT NOT NULL, closed_at TEXT, created_by TEXT, ticket_no TEXT, ticket_url TEXT);
CREATE TABLE repair_log (id INTEGER PRIMARY KEY AUTOINCREMENT, repair_id INTEGER NOT NULL, ts TEXT NOT NULL,
      status TEXT, note TEXT, user TEXT);
CREATE TABLE models (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, file TEXT NOT NULL, kind TEXT, size INTEGER NOT NULL DEFAULT 0,
    tags TEXT, notes TEXT, source_url TEXT, tris INTEGER, bbox TEXT, thumb INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, designer TEXT, license TEXT, profile TEXT, mw_profile_id TEXT, folder TEXT, ext_path TEXT, src_id INTEGER, ext_mtime REAL, is_new INTEGER NOT NULL DEFAULT 1);
CREATE TABLE lib_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE, folder TEXT, files INTEGER NOT NULL DEFAULT 0,
    last_scan TEXT, last_error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE model_profiles (name TEXT PRIMARY KEY COLLATE NOCASE, sort TEXT, plate TEXT, nozzle_temp TEXT, bed_temp TEXT, notes TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
      project_id INTEGER, customer_id INTEGER, date TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, ref_id INTEGER, cancelled_by INTEGER,
      data TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, due_date TEXT, keep_fees INTEGER, is_test INTEGER);
CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL,
      method TEXT, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reversed_of INTEGER);
CREATE TABLE invoice_logos (hash TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE dunnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, level INTEGER NOT NULL, date TEXT NOT NULL,
      pay_until TEXT NOT NULL, fee REAL NOT NULL DEFAULT 0, open_amount REAL NOT NULL, text TEXT, created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE receipt_archive_files (target TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
    hash TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (target, name));
CREATE TABLE wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, user_name TEXT, model_id INTEGER, link TEXT,
    title TEXT NOT NULL, color TEXT, material TEXT, qty INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'new', answer TEXT,
    planned_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, link_id INTEGER, public_token TEXT, photo TEXT, project_id INTEGER, purpose TEXT, guest_reply TEXT, guest_reply_at TEXT, guest_hint TEXT, seen INTEGER, color_hex TEXT, more_colors TEXT, wanted_by TEXT, model_from_wish INTEGER, reject_reason TEXT, file_name TEXT, file_size INTEGER, file_state TEXT, file_note TEXT, file_kind TEXT, guest_read_until INTEGER, workshop_read_until INTEGER, entered_by_workshop INTEGER NOT NULL DEFAULT 0);
CREATE TABLE calib (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, sort_key TEXT, spool_id INTEGER, label TEXT,
    nozzle TEXT, k REAL, flow REAL, temp REAL, bed REAL, speed REAL, note TEXT, updated_at TEXT NOT NULL);
CREATE TABLE parts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT, unit TEXT NOT NULL DEFAULT 'Stk',
    stock REAL NOT NULL DEFAULT 0, min REAL, location TEXT, url TEXT, price REAL, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE parts_log (id INTEGER PRIMARY KEY AUTOINCREMENT, part_id INTEGER NOT NULL, delta REAL NOT NULL, reason TEXT, ts TEXT NOT NULL);
CREATE TABLE model_parts (model_id INTEGER NOT NULL, part_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (model_id, part_id));
CREATE TABLE planned_parts (planned_id INTEGER NOT NULL, part_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (planned_id, part_id));
CREATE TABLE loc_sensors (location TEXT PRIMARY KEY, entity TEXT NOT NULL, max_rh REAL);
CREATE TABLE humidity_log (location TEXT NOT NULL, ts TEXT NOT NULL, rh REAL, temp REAL);
CREATE TABLE sort_tags (id INTEGER PRIMARY KEY AUTOINCREMENT, sort_key TEXT NOT NULL UNIQUE, manufacturer TEXT, material TEXT,
    color TEXT, color_hex TEXT, created_at TEXT NOT NULL);
CREATE TABLE wish_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, sender TEXT NOT NULL,
    text TEXT NOT NULL, created_at TEXT NOT NULL, kind TEXT, gateway_id INTEGER);
CREATE TABLE wish_images (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, gateway_id TEXT NOT NULL UNIQUE,
    message_gateway_id INTEGER, type TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER, height INTEGER, sha256 TEXT NOT NULL, bytes BLOB,
    status TEXT NOT NULL DEFAULT 'pending', reason TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE wish_parts (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 1, material TEXT,
    color TEXT, color_hex TEXT, done_qty INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, reprint INTEGER NOT NULL DEFAULT 0);
CREATE TABLE api_keys (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, prefix TEXT,
      rights TEXT NOT NULL DEFAULT 'read', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_used TEXT);
CREATE TABLE webhooks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '["*"]',
      secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, last_at TEXT, last_status TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE gateway_deletion (ext_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, app_part INTEGER NOT NULL DEFAULT 1, since TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, gateway_counter TEXT);
CREATE TABLE gateway_deletion_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, kind TEXT NOT NULL, account_no INTEGER NOT NULL,
      gateway TEXT, app TEXT, listed INTEGER NOT NULL DEFAULT 0, notice TEXT);
CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL,
    expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL, token_hash TEXT,
    account_days INTEGER);
CREATE TABLE gateway_block_pending (user_id INTEGER PRIMARY KEY, since TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT);
CREATE TABLE gateway_wish_ref (wish_id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE);
CREATE TABLE gateway_inquiry_open (ext_id INTEGER PRIMARY KEY, since TEXT NOT NULL, reason TEXT);
CREATE TABLE ai_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL, name TEXT, mail TEXT NOT NULL,
      source TEXT, result TEXT, error TEXT, stats TEXT, purchase_id INTEGER, force_llm INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, no_header INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, retry_at TEXT);
CREATE TABLE ai_alias (kind TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, PRIMARY KEY (kind, src));
CREATE TABLE demo_rows (tbl TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (tbl, rid));
CREATE TABLE demo_meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE gateway_delete_pending (user_id INTEGER PRIMARY KEY, name TEXT NOT NULL, counters TEXT, marked_at INTEGER NOT NULL);
CREATE TABLE gateway_delete_times (time INTEGER NOT NULL);
CREATE UNIQUE INDEX customers_no ON customers(customer_no);
CREATE TRIGGER spools_location_accessory_new AFTER INSERT ON spools
      WHEN NEW.location IS NOT NULL AND EXISTS (SELECT 1 FROM locations WHERE name = NEW.location COLLATE NOCASE AND only_accessories = 1)
      BEGIN UPDATE spools SET location = NULL WHERE id = NEW.id; END;
CREATE TRIGGER spools_location_accessory_update AFTER UPDATE OF location ON spools
      WHEN NEW.location IS NOT NULL AND EXISTS (SELECT 1 FROM locations WHERE name = NEW.location COLLATE NOCASE AND only_accessories = 1)
      BEGIN UPDATE spools SET location = NULL WHERE id = NEW.id; END;
CREATE TRIGGER spools_weigh_done AFTER UPDATE OF remaining_g, status ON spools
    WHEN NEW.weigh_g IS NOT NULL AND (COALESCE(NEW.remaining_g, 0) > COALESCE(OLD.remaining_g, 0) OR NEW.status = 'empty')
    BEGIN UPDATE spools SET weigh_g = NULL WHERE id = NEW.id; END;
CREATE TABLE spoolman_job_use (id INTEGER PRIMARY KEY, spool_id INTEGER NOT NULL, usage_id INTEGER NOT NULL,
  grams REAL NOT NULL, jobs TEXT NOT NULL);
CREATE INDEX job_events_job ON job_events (job_id, ts);
CREATE INDEX scale_log_spool ON scale_log (spool_id, id);
CREATE TRIGGER projects_paid_at_update AFTER UPDATE OF paid ON projects
      WHEN NEW.paid = 1 AND COALESCE(OLD.paid, 0) = 0 AND NEW.paid_at IS NULL
      BEGIN UPDATE projects SET paid_at = date('now', COALESCE((SELECT value FROM settings WHERE key = 'time_zone_offset'), 'localtime')) WHERE id = NEW.id; END;
CREATE TRIGGER projects_paid_at_insert AFTER INSERT ON projects WHEN NEW.paid = 1 AND NEW.paid_at IS NULL
      BEGIN UPDATE projects SET paid_at = date('now', COALESCE((SELECT value FROM settings WHERE key = 'time_zone_offset'), 'localtime')) WHERE id = NEW.id; END;
CREATE TRIGGER projects_paid_at_reset AFTER UPDATE OF paid ON projects
      WHEN COALESCE(NEW.paid, 0) = 0 AND NEW.paid_at IS NOT NULL
      BEGIN UPDATE projects SET paid_at = NULL WHERE id = NEW.id; END;
CREATE INDEX quote_photos_project ON quote_photos(project_id);
CREATE TRIGGER power_log_rev_insert AFTER INSERT ON power_log WHEN NEW.hour < strftime('%Y-%m-%dT%H', 'now', '-1 day') BEGIN UPDATE power_log_rev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER power_log_rev_update AFTER UPDATE ON power_log WHEN OLD.hour < strftime('%Y-%m-%dT%H', 'now', '-1 day') OR NEW.hour < strftime('%Y-%m-%dT%H', 'now', '-1 day') BEGIN UPDATE power_log_rev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER power_log_rev_delete AFTER DELETE ON power_log WHEN OLD.hour < strftime('%Y-%m-%dT%H', 'now', '-1 day') BEGIN UPDATE power_log_rev SET rev = rev + 1 WHERE id = 1; END;
CREATE INDEX purchase_receipt_devices_receipt ON purchase_receipt_devices (receipt_id);
CREATE INDEX app_log_ts ON app_log (ts);
CREATE INDEX repairs_device ON repairs (device_kind, device_id);
CREATE INDEX repair_log_repair ON repair_log (repair_id, id);
CREATE INDEX payments_inv ON payments(invoice_id);
CREATE TRIGGER invoice_number_remember AFTER INSERT ON invoices
        BEGIN INSERT OR IGNORE INTO invoice_numbers_issued (no) VALUES (NEW.no); END;
CREATE INDEX invoices_project ON invoices(project_id);
CREATE INDEX invoices_customer ON invoices(customer_id);
CREATE INDEX invoices_ref ON invoices(ref_id);
CREATE INDEX dunnings_invoice ON dunnings (invoice_id, level);
CREATE INDEX wish_messages_wish ON wish_messages(wish_id, created_at);
CREATE INDEX wish_images_wish ON wish_images(wish_id);
CREATE INDEX wish_parts_wish ON wish_parts(wish_id, position);
CREATE TRIGGER wish_parts_cleanup AFTER DELETE ON wishes BEGIN DELETE FROM wish_parts WHERE wish_id = OLD.id; END;
CREATE INDEX print_items_print ON print_items(print_id);
CREATE INDEX print_items_spool ON print_items(spool_id);
CREATE INDEX usage_log_spool ON usage_log(spool_id, date);
CREATE INDEX usage_log_print ON usage_log(print_id);
CREATE INDEX prints_project ON prints(project_id);
CREATE INDEX prints_printer ON prints(printer_id, date);
CREATE INDEX prints_date ON prints(date, id);
CREATE INDEX printer_jobs_printer ON printer_jobs(printer_id, id);
CREATE INDEX printer_jobs_print ON printer_jobs(print_id);
CREATE INDEX spools_ams ON spools(ams_unit_id, ams_slot);
CREATE INDEX spools_rfid ON spools(rfid);
CREATE INDEX spools_cap ON spools(cap_no);
CREATE INDEX spools_purchase ON spools(purchase_id);
CREATE INDEX hotends_purchase ON hotends(purchase_id);
CREATE INDEX expenses_purchase ON expenses(purchase_id);
CREATE INDEX accessory_stock_expense ON accessory_stock(expense_id);
CREATE INDEX projects_customer ON projects(customer_id);
CREATE INDEX planned_prints_project ON planned_prints(project_id, done, id);
CREATE INDEX humidity_log_loc_ts ON humidity_log(location, ts);
CREATE INDEX humidity_log_ts ON humidity_log(ts);
CREATE INDEX empty_spool_log_spool ON empty_spool_log(spool_id);
CREATE INDEX dry_log_spool ON dry_log(spool_id, date);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX maint_log_printer ON maint_log(printer_id, done_at);
CREATE INDEX parts_log_part ON parts_log(part_id);
CREATE INDEX calib_spool ON calib(kind, spool_id);
CREATE INDEX calib_sort ON calib(kind, sort_key);
CREATE INDEX models_src ON models(src_id);
CREATE INDEX wishes_user ON wishes(user_id);
CREATE INDEX trash_created ON trash(created_at);
CREATE INDEX shop_links_shopping ON shop_links(shopping_id);
CREATE INDEX price_history_shopping ON price_history(shopping_id, date);
CREATE INDEX payments_date ON payments(date);
CREATE INDEX invoices_date ON invoices(date);
CREATE INDEX payments_invoice ON payments(invoice_id);
CREATE INDEX usage_log_date ON usage_log(date);
CREATE INDEX prints_review ON prints(review) WHERE review > 0;
CREATE INDEX printer_jobs_file ON printer_jobs(file_name) WHERE file_name IS NOT NULL;
CREATE INDEX printer_jobs_ended ON printer_jobs(ended_at);
CREATE INDEX prints_photo ON prints(photo) WHERE photo IS NOT NULL;
CREATE INDEX prints_timelapse ON prints(timelapse) WHERE timelapse IS NOT NULL;
CREATE UNIQUE INDEX projects_token ON projects(public_token) WHERE public_token IS NOT NULL;
CREATE TABLE power_price_log (from_ms INTEGER PRIMARY KEY, until_ms INTEGER NOT NULL, price REAL NOT NULL);
CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT, model_id INTEGER,
    auto_file INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE product_variants (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, name TEXT NOT NULL,
    color_hex TEXT, min_stock INTEGER, sku TEXT);
CREATE TABLE product_parts (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, name TEXT NOT NULL,
    per_product INTEGER NOT NULL DEFAULT 1);
CREATE TABLE print_products (id INTEGER PRIMARY KEY AUTOINCREMENT, print_id INTEGER NOT NULL, variant_id INTEGER NOT NULL,
    product_part_id INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL, good INTEGER);
CREATE UNIQUE INDEX print_products_once ON print_products(print_id, variant_id, product_part_id);
CREATE TABLE product_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, variant_id INTEGER NOT NULL, product_part_id INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL, qty INTEGER NOT NULL, date TEXT NOT NULL, project_id INTEGER, note TEXT, created_at TEXT NOT NULL);
CREATE INDEX product_moves_variant ON product_moves(variant_id);
CREATE TABLE product_transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, variant_id INTEGER NOT NULL, from_id INTEGER NOT NULL DEFAULT 0,
    to_id INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX product_transfers_variant ON product_transfers(variant_id);
CREATE TABLE project_slips (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL,
    carrier TEXT, tracking_no TEXT, shipped_on TEXT);
CREATE TABLE slip_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, position INTEGER NOT NULL,
    kind TEXT NOT NULL, name TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, manual INTEGER NOT NULL DEFAULT 0, done_at TEXT, done_by TEXT);
CREATE INDEX slip_steps_project ON slip_steps(project_id, position);
CREATE TABLE queue_ticks (job_id INTEGER PRIMARY KEY, planned_id INTEGER NOT NULL, planned_created TEXT NOT NULL,
    at TEXT NOT NULL);
CREATE TABLE print_reprints (print_id INTEGER PRIMARY KEY, again INTEGER NOT NULL, planned_id INTEGER, planned_created TEXT,
    missing INTEGER, at TEXT NOT NULL);
CREATE TABLE own_kinds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, credential_id TEXT NOT NULL UNIQUE, public_key TEXT NOT NULL,
    alg INTEGER NOT NULL, sign_count INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, rp_id TEXT NOT NULL,
    created_at TEXT NOT NULL, last_used TEXT, pass_mark TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shop_item_map (channel TEXT NOT NULL, item TEXT NOT NULL, variant_id INTEGER NOT NULL, PRIMARY KEY(channel, item));
CREATE TABLE IF NOT EXISTS shop_orders (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, order_no TEXT NOT NULL, order_date TEXT, order_total REAL, project_id INTEGER, project_at TEXT, mark TEXT, customer_id INTEGER, customer_mark TEXT, batch TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS shop_orders_no ON shop_orders(order_no);
CREATE TABLE auth_assistant_clients (
      client_id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, touched_at INTEGER NOT NULL);
CREATE TABLE auth_assistant_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL, client_name TEXT NOT NULL, redirect_host TEXT NOT NULL, user_id INTEGER NOT NULL,
      pass_mark TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, created_at TEXT NOT NULL, last_used INTEGER NOT NULL,
      access_hash TEXT NOT NULL, access_expires INTEGER NOT NULL, refresh_hash TEXT NOT NULL);
CREATE TABLE auth_assistant_spent (hash TEXT PRIMARY KEY, grant_id INTEGER NOT NULL, spent_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_offers ( id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, version INTEGER NOT NULL, released_at TEXT NOT NULL, valid_until TEXT NOT NULL, total REAL NOT NULL, doc TEXT NOT NULL, state TEXT NOT NULL, answered_at TEXT, answer_name TEXT, answer_message TEXT, seen_at TEXT);
CREATE INDEX IF NOT EXISTS project_offers_project ON project_offers(project_id);
CREATE TABLE IF NOT EXISTS project_work_steps ( id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, position INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, minutes REAL NOT NULL, qty INTEGER NOT NULL DEFAULT 1, shown INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS project_work_steps_project ON project_work_steps(project_id);
CREATE TABLE markets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, date TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0, closed_at TEXT, booked_on TEXT, cash_amount REAL, card_amount REAL, income_amount REAL, vat_pct REAL,
    booked_top INTEGER, moved_from INTEGER, moved_top INTEGER, created_at TEXT NOT NULL);
CREATE TABLE market_items (id INTEGER PRIMARY KEY AUTOINCREMENT, market_id INTEGER NOT NULL, variant_id INTEGER NOT NULL,
    name TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL DEFAULT 0, rest INTEGER, gifted INTEGER,
    broken INTEGER);
CREATE INDEX market_items_market ON market_items(market_id);
CREATE TABLE spool_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL REFERENCES spools(id) ON DELETE CASCADE, at TEXT NOT NULL,
    way TEXT NOT NULL, location TEXT, bin INTEGER, in_unit INTEGER NOT NULL DEFAULT 0, older INTEGER NOT NULL DEFAULT 0);
CREATE TABLE vat_undo (
    id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, row_id INTEGER NOT NULL, old_price REAL, new_price REAL);
