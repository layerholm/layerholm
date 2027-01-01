// Every named field of the settings forms with a value to type in and where the server keeps it (tests/settings-fields-edge-test.mjs).
// A new field in one of these forms must be listed here, otherwise the test is red. Addresses are on this machine only.
import path from 'node:path';

/**
 * One settings form. `values`: name → new value; null = take the other state (checkbox) or the other option (select); a list for repeated names.
 * `secrets`: the field stays empty after reload and no answer of the server contains the value. `transient`: typed in but never stored.
 * @typedef {object} FormSpec
 * @property {string} form CSS selector
 * @property {Record<string, any>} values
 * @property {string[]} [secrets]
 * @property {string[]} [transient]
 * @property {boolean} [gone] the form is not shown any more after the reload, only the server is compared
 * @property {(get: (p: string) => Promise<any>) => Promise<Record<string, any>>} server name → stored value
 */

/**
 * Server names of fields whose setting has another name.
 * @param {Record<string, any>} data
 * @param {Record<string, string>} names field → key
 * @returns {Record<string, any>}
 */
const pick = (data, names) => Object.fromEntries(Object.entries(names).map(([field, key]) => [field, data[key]]));
/** Same name in the form and on the server. @param {any} data @param {string[]} keys @returns {Record<string, any>} */
const same = (data, keys) => pick(data, Object.fromEntries(keys.map((k) => [k, k])));

const COSTS = ['power_price', 'consumables_default_per_h', 'consumables_min_hours', 'failure_markup_pct', 'default_margin_pct', 'quote_hourly_rate',
  'quote_vat_pct', 'hygroscopic', 'drying_weeks', 'ams_hum_max', 'shelf_days', 'hot_dry_materials',
  'abrasive_wear_maint', 'abrasive_wear_cost'];
const BIZ = ['biz_name', 'biz_owner', 'biz_street', 'biz_zip', 'biz_city', 'biz_country', 'biz_email', 'biz_phone', 'biz_web', 'biz_small', 'biz_taxno',
  'biz_vatid', 'biz_register', 'biz_iban', 'biz_bic', 'biz_bank', 'biz_holder', 'biz_pay_days', 'biz_footer', 'einvoice_format'];

/** @param {number} id printer @returns {FormSpec['server']} connection and costs of one printer card */
const cardServer = (id) => async (get) => {
  const card = await get(`printer/config?id=${id}`), row = (await get('printers')).find((p) => p.id === id);
  return { ...card, price: row.price_net ?? row.price, vat_mode: row.vat_mode, vat_pct: row.vat_pct,
    lifetime: row.lifetime_hours, power: row.power_w, active: row.active, code: card.code_set };
};

/** Devices: printers, time-lapse, quiet hours, status light.
 * @returns {FormSpec[]} */
function printerForms() {
  return [
    { form: 'form[data-prn="1"]', secrets: ['code'], values: { name: 'Werkstatt-Drucker', iface: 'bambu', model: 'X1C', ip: '127.0.0.5', serial: 'SN1234567890', code: 'Zq9Xw7Kp',
      enabled: null, fetch: null, camera_url: 'http://127.0.0.5:9/cam', track_switch: null, price: '499,5', lifetime: '6000', power: '180',
      vat_mode: 'net', vat_pct: '7' },
      server: cardServer(1) },
    { form: '#prn-global', values: { multicolor_name: null, auto_book: null, snapshot: null, rfid_autocreate: null, camera_gate: null, camera_gap_s: '25' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const s = await get('settings'); return { ...s, snapshot: s.printer_snapshot }; } },
    { form: '#tl-form', values: { timelapse_interval: '45', timelapse_keep_days: '12' },
      /** What the server holds under the names of the form. */
      server: (get) => get('settings') },
    { form: '#quiet-form', values: { q_all: '22:00-07:00', q_1: '23:00-06:00', q_2: '13:00-15:00', q_3: '01:00-02:00', pv_window: '11:00-15:00' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const s = await get('settings');
        return { q_all: s.quiet_hours.all, q_1: s.quiet_hours[1], q_2: s.quiet_hours[2], q_3: s.quiet_hours[3], pv_window: s.pv_window }; } },
    { form: 'form[data-prn="3"]', values: { name: 'Prusa', iface: 'prusalink', model: null, ip: '127.0.0.8', login: 'maker' }, server: cardServer(3) },
    { form: '#slight-form', values: { host: '127.0.0.5' },
      /** What the server holds under the names of the form. */
      server: (get) => get('statuslight/config') },
  ];
}

/** Server values of the idle form. @type {FormSpec['server']} */
const fromIdle = (get) => get('idle');

/** Power: smoke detector, outlets, idle, heat warning, Shelly Cloud, PV.
 * @returns {FormSpec[]} */
function powerForms() {
  return [
    { form: '#smoke-form', values: { entities: 'binary_sensor.smoke', states: 'on, smoke' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const s = (await get('safety/status')).smoke; return { entities: s.entities.join(', '), states: s.states }; } },
    { form: '#pw-form', secrets: ['fritz_pass', 'ha_token'], values: { strips: 'tasmota:127.0.0.5', fritz_host: '127.0.0.6', fritz_user: 'layer',
      fritz_pass: 'secret-fritz-2', ha_url: 'http://127.0.0.7:8123', ha_token: 'secret-ha-3' },
      /** What the server holds under the names of the form. */
      server: async (get) => {
      const s = await get('settings'), c = await get('power/config');
      return { ...same(s, ['fritz_host', 'fritz_user', 'ha_url']), strips: c.strips.join('\n'), fritz_pass: s.fritz_pass_set, ha_token: s.ha_token_set };
    } },
    { form: '#idle-form', values: { min: '45', off_min: '90', off: null }, server: fromIdle },
    { form: '#heat-form', values: { heat_warn_count: '7', heat_warn_watts: '2500' },
      /** What the server holds under the names of the form. */
      server: (get) => get('settings') },
    { form: '#cloud-form', secrets: ['key'], transient: ['from'], values: { server: 'shelly-1-eu.shelly.cloud', key: 'secret-cloud-4', from: '2025-02-03' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const c = await get('power/cloud'); return { server: c.server, key: c.key_set }; } },
    { form: '#pv-form', secrets: ['ha_token'], values: { pv_enabled: null, feed_in_price: '0,09', ha_url: 'http://127.0.0.7:8123', ha_token: 'secret-ha-3',
      ha_grid_entity: 'sensor.netz', ha_grid_invert: null },
      /** What the server holds under the names of the form. */
      server: async (get) => { const s = await get('settings'); return { ...s, ha_token: s.ha_token_set }; } },
  ];
}

/** Stock, purchase, costs.
 * @returns {FormSpec[]} */
function stockForms() {
  return [
    { form: '#tare-form', values: { t0: '241', t1: '199', t2: '307' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const t = await get('spool_tare'); return { t0: t[0].own, t1: t[1].own, t2: t[2].own }; } },
    { form: '#buy-form', values: { price_check_enabled: null, price_check_hours: '9', default_shipping: '6,75', price_ki: null, order_lead_days: '33',
      shop_lead_days: 'Testladen: 4', price_vat_basis: null, price_vat_mode: null, price_vat_pct: '7' },
      /** What the server holds under the names of the form. */
      server: (get) => get('settings') },
    // the same setting as in the costs form, saved first: the costs form overwrites it, so only the save itself counts here
    { form: '#price-form', values: { power_price: '0,43' }, transient: ['power_price'],
      /** What the server holds under the names of the form. */
      server: async (get) => same(await get('settings'), ['power_price']) },
    { form: '#set-form', values: { power_price: '0,41', consumables_default_per_h: '0,22', consumables_min_hours: '66', failure_markup_pct: '8',
      default_margin_pct: '35', quote_hourly_rate: '27,5', quote_vat_pct: '7', hygroscopic: 'PETG, PA', drying_weeks: '6', ams_hum_max: '47', shelf_days: '33',
      hot_dry_materials: 'ABS, PC', abrasive_wear_maint: '3', abrasive_wear_cost: '1,8' },
      /** What the server holds under the names of the form. */
      server: async (get) => same(await get('settings'), COSTS) },
    { form: '#tariff-form', values: { power_price_mode: 'time', ha_price_entity: 'sensor.electricity_price' },
      /** What the server holds under the names of the form. */
      server: async (get) => same(await get('settings'), ['power_price_mode', 'ha_price_entity']) },
  ];
}

/** Invoices.
 * @returns {FormSpec[]} */
function invoiceForms() {
  return [
    { form: '#biz-form', values: { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Weg 3', biz_zip: '54321', biz_city: 'Musterstadt',
      biz_country: 'AT', biz_email: 'a@example.org', biz_phone: '0123', biz_web: 'example.org', biz_small: null, biz_taxno: '12/345', biz_vatid: 'DE123456789',
      biz_register: 'HRB 1', biz_iban: 'DE89370400440532013000', biz_bic: 'COBADEFFXXX', biz_bank: 'Testbank', biz_holder: 'Max Muster', biz_pay_days: '21',
      biz_footer: 'Danke', einvoice_format: null },
      /** What the server holds under the names of the form. */
      server: async (get) => same(await get('settings'), BIZ) },
    { form: '#vat-rates-form', values: { tax_rate_pct: ['19', '7', '5'], tax_rate_label: ['Regelsatz', 'Ermäßigt', 'Sonder'] },
      /** What the server holds under the names of the form. */
      server: async (get) => {
      const rates = (await get('settings')).vat_rates;
      return { tax_rate_pct: rates.map((r) => r.pct), tax_rate_label: rates.map((r) => r.label) };
    } },
  ];
}

/** Server values of the notification form: event switches are one map. @param {(p: string) => Promise<any>} get @returns {Promise<Record<string, any>>} */
async function notifyServer(get) {
  const n = await get('notify/config');
  const events = Object.fromEntries(Object.entries(n.types).map(([k, v]) => [`t_${k}`, v]));
  return { ...n, ...events, tg_token: n.tg_token_set };
}

/** Event switches of the notification form: every one is flipped. */
export const EVENT_FIELD = /^(t_|f_tg_booking$)/; // f_tg_booking: the switch of the function, it saves itself (feature-switches.js)
/** Quiet hours of one printer: the field appears for every printer in operation. */
export const QUIET_FIELD = /^q_\d+$/;

/** Notifications, mail server, Home Assistant, Spoolman, AI.
 * @returns {FormSpec[]} */
function linkForms() {
  return [
    { form: '#nf-form', secrets: ['tg_token'], values: { ntfy_topic: 'layerholm-probe', ntfy_server: 'http://127.0.0.1:9', tg_token: '123456789:AAHsecretTg5abcdefghijklmnopqrstu',
      email_extra: null, email_to: 'b@example.org', low_g: '150', app_url: 'http://127.0.0.1:9', cool_c: '40', quiet_from: '21', quiet_to: '6' }, server: notifyServer },
    { form: '#mail-form', secrets: ['pass'], values: { host: '127.0.0.1', secure: null, port: '2525', user: 'post', pass: 'secret-mail-6', from: 'c@example.org',
      from_name: 'Werkstatt' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const m = await get('mail/config'); return { ...m, pass: m.pass_set }; } },
    { form: '#ha-form', secrets: ['pass'], values: { enabled: null, mode: null, host: '127.0.0.1', port: '1884', user: 'ha', pass: 'secret-mqtt-7',
      prefix: 'testhome', tls: null, interval: '90' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const h = await get('homeassistant'); return { ...h, pass: h.pass_set }; } },
    { form: '#sm-form', values: { enabled: null, allow: '192.168.99.60' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const s = await get('spoolmanapi'); return { enabled: s.enabled, allow: s.allow.join(', ') }; } },
    { form: '#ki-form', secrets: ['ai_api_key'], values: { ai_provider: 'ollama', ai_url: 'http://127.0.0.1:9', ai_model: 'probe:1b', ai_vision_model: 'vision:1b',
      ai_threads: '3', ai_timeout: '900', ai_api_url: 'http://127.0.0.1:9/v1', ai_api_model: 'probe-api', ai_api_key: 'secret-ki-8' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const k = await get('ai/settings'); return { ...k, ai_api_key: k.ki_api_key_set }; } },
  ];
}

/** Values of the backup plan as the form names them. @param {(p: string) => Promise<any>} get @returns {Promise<Record<string, any>>} */
async function planServer(get) {
  const c = (await get('backup-plan')).complete;
  const levels = Object.entries(c.levels).flatMap(([kind, set]) => Object.entries(set).map(([level, v]) => [`${kind}.${level}`, v]));
  return { ...c.complete, ...Object.fromEntries(levels), receipts_only_new: c.receipts_only_new };
}

/** Values of the receipt archive as the form names them. @param {(p: string) => Promise<any>} get @returns {Promise<Record<string, any>>} */
async function archiveServer(get) {
  const a = await get('receipt-archive');
  const plans = ['receipts', 'customers'].flatMap((p) => Object.entries(a[p]).map(([k, v]) => [`${p}_${k}`, v]));
  return { ...a, ...Object.fromEntries(plans), pass: a.pass_set };
}

/**
 * Backup, receipt archive, copy elsewhere.
 * @param {string} dir folder for the backup targets
 * @returns {FormSpec[]}
 */
function backupForms(dir) {
  const levels = Object.fromEntries(['local', 'nas', 'complete'].flatMap((k, i) => ['daily', 'weekly', 'monthly', 'yearly']
    .map((level, j) => [`${k}.${level}`, String(i + j + 13)])));
  return [
    { form: '#off-form', secrets: ['pass'], values: { enabled: null, target: path.join(dir, 'copy'), user: 'nas', pass: 'secret-nas-9', domain: 'HEIM' },
      /** What the server holds under the names of the form. */
      server: async (get) => { const o = await get('offsite'); return { ...o, pass: o.pass_set }; } },
    { form: '#backup-form', values: { enabled: null, receipts_only_new: null, mode: 'monthly', time: '03:15', day: '3', mday: '9', ...levels }, server: planServer },
    { form: '#receiptarchive-form', secrets: ['pass'], values: { destination: 'own', target: path.join(dir, 'receipts'), user: 'arc', pass: 'secret-arc-10',
      domain: 'WG', receipts_mode: 'weekly', receipts_time: '04:10', receipts_day: '2', customers_mode: null, customers_time: '05:20', customers_day: '4',
      customers_keep: '5' }, server: archiveServer },
  ];
}

/** Time zone, disk space.
 * @returns {FormSpec[]} */
function systemForms() {
  return [
    { form: '#zone-form', values: { time_zone: 'Europe/Vienna' },
      /** What the server holds under the names of the form. */
      server: (get) => get('settings') },
    { form: '#stor-form', values: { storage_warn_free_mb: '1234', storage_min_free_mb: '321', storage_archive_max_mb: '2345' },
      /** What the server holds under the names of the form. */
      server: (get) => get('settings') },
    // last: a printer taken out of operation has no card any more, and no quiet hours of its own (its quiet hours field is in the page, but not typed in)
    { form: 'form[data-prn="4"]', values: { model: 'X1C', active: null }, gone: true, server: cardServer(4) },
  ];
}

/** All settings forms with stored values. @param {string} dir folder for backup targets @returns {FormSpec[]} */
export const settingsForms = (dir) => [...printerForms(), ...powerForms(), ...stockForms(), ...invoiceForms(), ...linkForms(), ...backupForms(dir), ...systemForms()];

/** Forms that do something instead of keeping values; their fields are typed and checked apart. */
export const ACTION_FORMS = { '#acc-pw': ['old', 'password', 'repeat'], '#ls-add': ['path', 'folder', 'mode'], '#backup-crypto': ['pw1', 'pw2', 'understood'] };
