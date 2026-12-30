// Core › settings: read (with cache), validate, save and prepare for the browser (see lib/core/core.js).
import fs from 'node:fs';
import { mwstInputOk, MWST_ERROR, vatAnswered, countryTyped } from '../billing/invoice-basics.js';
import { normalizeChannels } from '../billing/offer-extras.js';
import { GATEWAY_SETTINGS, IP_DAYS_DEFAULT } from '../gateway/gateway-settings.js';
import { MAX_PRIVATE_TOTAL, MAX_FLAT_RATE, flatRateOut } from '../billing/dunning-fees.js';
import { FEATURES, USAGE_KINDS, usageDefaults } from './features.js';
import { SETTING_JSON_MAPS, SETTING_VALUE_MAPS } from '../db/values-json.js';
import { featureKeysNew, FEATURE_KEY_RE } from './feature-names.js';
import { materialHelpNormalize, MATERIAL_HELP_DEFAULT } from '../inventory/material-help.js';
import { settingFor } from './settings-audience.js';
import { strictNumber } from './input-values.js';
import { WIZARD_OPEN } from './update-check.js';
import { settingInstruction, SECRET_KEY, settingDelete } from './setting-save.js';
import { SETTING_RENAMES } from '../db/names-migration.js';
import { readAmount } from './input-values.js';
import { HttpError } from '../http/http-error.js';
import { MULTICOLOR_CHOICE } from './terms.js';
import { guestAddress } from '../gateway/gateway-guests.js';
import { legalText } from '../billing/legal-texts.js';
import { shopLeadTimesText, LEAD_SETTING_KEYS } from '../inventory/lead-times.js';
import { TARIFF_SETTING_KEYS, tariffChecks } from '../power/tariff.js';
import { zoneChecked, zoneActive, zoneAfterSave, ZONE_SETTING, OFFSET_SETTING } from './time-zone.js';
import { oldSettingName } from '../db/names-migration.js';
import { fieldLabel } from '../util/field-labels.js';
import { numberRepair } from './stored-numbers.js';
import { brokenAddress, schemeMissing, schemeMissingText } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';
/** What the address of the QR codes may look like. */
const QR_BASE_FORM = 'Adresse für QR-Codes ungültig: nur Anfang der Adresse, z. B. https://layerholm.meinname.ddnss.de oder http://layerholm.home';
/** Message for a refused address, a missing http:// named first. @param {string} value @param {string} label @param {string} example @param {string} other @returns {string} */
const addressText = (value, label, example, other) => (schemeMissing(value) ? schemeMissingText(label, example) : other);

/** @typedef {import('./types.js').AppRequest} AppRequest */
/** @typedef {import('./types.js').JsonBody} JsonBody */
/** @typedef {import('./core.js').Core} Core */

/** BIC (ISO 9362): bank (4 letters), country (2), location (2), optional branch (3) */
const BIC_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
// List of tax rates ('Einstellungen › Rechnungen & Angebote'): at most this many entries, description this long
const MAX_VAT_RATES = 20;
const MAX_VAT_LABEL = 80;
/** Maximum period of the guest gateway for deletion in days (ten years) */
const MAX_GATEWAY_DAYS = 3650;
/** Internet addresses stay at most this many days (owner decision: after 7 days no full address is left) */
const MAX_GATEWAY_IP_DAYS = IP_DAYS_DEFAULT;
/** Settings of the guest gateway (M7): deletion periods, deletion queue, rebuild on its own.
 * gateway_external and gateway_protection (external access) are deliberately not here: only the route pforte/zugang (lib/gateway/gateway-access.js) sets them,
 * and it has the loosening confirmed. */
const GATEWAY_SETTING_KEYS = GATEWAY_SETTINGS;
/** Upper limit of all numeric settings without their own check (tests fake `Platte voll` (disk full) with 999 999 999 MB) */
const MAX_NUMBER_SETTING = 1e9;
/** Upper limit of the storage settings in MB (10 TB) */
const MAX_STORAGE_MB = 10_000_000;
/** Integer as text: digits, optionally with a minus */
const GANZ_RE = /^-?\d{1,15}$/;
/**
 * Reminder levels (days) or reminder fees as a list `7;14;21`: at most three values. More values, unreadable values, negatives, fractions for days,
 * a value above max and a falling day sequence → 400, nothing is cut or capped. Before, `abc` silently became [0] and `7,5` became 7.5 days (audit run 9, F9e-04).
 * @param {any} value list or text
 * @param {number} max upper limit per value
 * @param {boolean} money money amounts (`1.234` = 1234 €) instead of whole days
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number[]}
 */
function dunningParse(value, max, money, HttpError) {
  const parts = (Array.isArray(value) ? value : String(value ?? '').split(/[;\s]+/)).filter((x) => x !== '' && x !== null && x !== undefined);
  if (parts.length > 3) throw new HttpError(400, money ? 'Höchstens drei Gebühren, z. B. 0;2,50;2,50' : 'Höchstens drei Mahnstufen, z. B. 7;14;21');
  const numbers = parts.map((x) => (money ? readAmount(x) : (/^\d{1,4}$/.test(String(x).trim()) ? Number(String(x).trim()) : null)));
  if (numbers.some((n) => n === null || !(n >= 0 && n <= max))) {
    throw new HttpError(400, money ? `Mahngebühren für Privatkunden: 0 bis ${max} € je Stufe. Du darfst nur deine tatsächlichen Kosten verlangen`
      : `Mahnstufen als ganze Tage von 0 bis ${max}`);
  }
  const read = /** @type {number[]} */ (numbers);
  if (!money && read.some((n, i) => i > 0 && n < read[i - 1])) throw new HttpError(400, 'Mahnstufen aufsteigend, z. B. 7;14;21');
  return read;
}
/**
 * Reminder fees for private customers and clubs: the first level is free, a fee there is refused.
 * @param {any} value list or text
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number[]}
 */
function dunningFees(value, HttpError) {
  const fees = dunningParse(value, MAX_PRIVATE_TOTAL, true, HttpError);
  if (fees[0] > 0) throw new HttpError(400, 'Die erste Mahnstufe ist immer kostenlos: Trag dort 0 ein');
  return fees;
}
/**
 * Integer within the limits, empty = default. Anything else is refused instead of limited or replaced: the user learns the limits, nothing is saved.
 * Before, `abc` turned into the default (F9d-06) and `500` into the limit. Only digits count: `1e1`, `0x10` and `1.000` used to be read as numbers.
 * Only for input from the browser; stored values of a backup or an older version are not checked here.
 * @param {unknown} value input
 * @param {{ label: string, lo: number, hi: number, defaults: number }} field name of the input field, limits, value for empty input
 * @returns {number}
 */
function ganzStrict(value, { label, lo, hi, defaults }) {
  const s = String(value ?? '').trim();
  if (s === '') return defaults;
  if (!GANZ_RE.test(s) || Number(s) < lo || Number(s) > hi) throw new HttpError(400, `${label}: Gib eine ganze Zahl von ${lo} bis ${hi} ein`);
  return Number(s);
}
/** Field name in the interface, limits and value for empty input of the number settings (data: setting-limits.json) */
const LIMIT_TABLES = JSON.parse(fs.readFileSync(new URL('./setting-limits.json', import.meta.url), 'utf8'));
/** Integer settings whose limits are told to the user */
const STRICT_LIMITS = /** @type {Record<string, { label: string, lo: number, hi: number, defaults: number }>} */ (LIMIT_TABLES.integers);
/** One check per setting of STRICT_LIMITS, for SETTING_NORMALIZERS */
const STRICT_CHECKS = Object.fromEntries(Object.entries(STRICT_LIMITS).map(([key, field]) => [key, (/** @type {unknown} */ v) => ganzStrict(v, field)]));
/** Sliders of the background image: name in the interface, largest value shown there, stored value per shown unit, default */
const BACKGROUND_SLIDERS = /** @type {{ bg_dim: Slider, bg_blur: Slider }} */ (LIMIT_TABLES.sliders);
/** @typedef {{ label: string, hi: number, shown: number, defaults: number }} Slider */
/**
 * Value of a background slider; outside its range → 400, empty = default.
 * @param {keyof typeof BACKGROUND_SLIDERS} key
 * @param {unknown} value input
 * @returns {number}
 */
function sliderStrict(key, value) {
  const { label, hi, shown, defaults } = BACKGROUND_SLIDERS[key];
  if (value === null || String(value ?? '').trim() === '') return defaults;
  const v = Number(value);
  if (!(v >= 0 && v <= hi) || (key === 'bg_blur' && !Number.isInteger(v))) throw new HttpError(400, `${label}: Gib eine Zahl von 0 bis ${shown} ein`);
  return v;
}
/**
 * Flat fee of the dunning settings: an unreadable value or one above the legal limit is said, not turned into 40 €.
 * @param {unknown} value
 * @returns {number}
 */
function flatFeeIn(value) {
  const fee = strictNumber(value, 'Pauschale (€)') === null ? null : readAmount(value);
  if (fee !== null && !(fee >= 0 && fee <= MAX_FLAT_RATE)) {
    throw new HttpError(400, `Pauschale (€): 0 bis ${MAX_FLAT_RATE} €. Mehr erlaubt § 288 Abs. 5 BGB nicht`);
  }
  return flatRateOut(value);
}
/** Money amounts among the numeric settings: `1.000` = 1000 € as everywhere (audit run 9, F9b-04) */
const MONEY_SETTINGS = new Set(['power_price', 'quote_hourly_rate', 'default_shipping', 'feed_in_price', 'consumables_default_per_h']);
/**
 * Read another numeric setting: yes/no arrives as 1/0 or true/false; never negative, never above MAX_NUMBER_SETTING (J9-03).
 * @param {string} key name (for the error message)
 * @param {unknown} value input
 * @param {(v: unknown) => number|null} parseNumber read a number with a comma
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number} throws 400 on an invalid value
 */
function numberSetting(key, value, parseNumber, HttpError) {
  const n = typeof value === 'boolean' ? Number(value) : (MONEY_SETTINGS.has(key) ? readAmount : parseNumber)(value);
  const [lo, hi] = NUMBER_AREA[key] || (YES_NO.has(key) ? [0, 1] : [0, MAX_NUMBER_SETTING]);
  if (n === null || (YES_NO.has(key) && n !== 0 && n !== 1)) throw new HttpError(400, `Ungültiger Wert für „${fieldLabel(key)}“`);
  if (n < lo || n > hi) throw new HttpError(400, `„${fieldLabel(key)}“: Zahl von ${lo} bis ${hi}`);
  return n;
}
/** Yes/no switches among the numeric settings: only 0 or 1 (before, 5 or 0.5 were saved – F9c-08) */
const YES_NO = new Set(['price_check_enabled', 'price_ki', 'printer_live', 'printer_fetch', 'pv_enabled', 'ha_grid_invert', 'printer_snapshot', 'auto_book',
  'rfid_autocreate', 'camera_gate']);
const MAX_KWH_PRICE = 10;
const MAX_MARGIN_PCT = 1000;
/** Hourly rate, shipping, wear per hour */
const MAX_AMOUNT = 10000;
/**
 * Sensible ranges of individual numeric settings (F9c-08, F9b-08, p14c): misprint surcharge and humidity at most 100 %, price check at most hourly,
 * prices with an upper limit that only a typo passes.
 * @type {Record<string, [number, number]>}
 */
const NUMBER_AREA = { failure_markup_pct: [0, 100], price_check_hours: [1, MAX_NUMBER_SETTING], ams_hum_max: [0, 100], default_margin_pct: [0, MAX_MARGIN_PCT],
  power_price: [0, MAX_KWH_PRICE], feed_in_price: [0, MAX_KWH_PRICE], quote_hourly_rate: [0, MAX_AMOUNT], default_shipping: [0, MAX_AMOUNT],
  consumables_default_per_h: [0, MAX_AMOUNT],
  // Storage limits in MB: at most 10 TB – 999999999 would otherwise block every write (audit run 9, F9d-04)
  storage_min_free_mb: [0, MAX_STORAGE_MB], storage_warn_free_mb: [0, MAX_STORAGE_MB], storage_archive_max_mb: [0, MAX_STORAGE_MB] };
/**
 * `Mindestens frei` (minimum free) must not be larger than the whole disk: 999999999 MB would otherwise report `voll` (full) with hundreds of GB free and
 * block every write (audit run 9, F9d-04). Disk not measurable: only the fixed upper limit.
 * @param {unknown} value input (number in MB, range 0 … MAX_STORAGE_MB)
 * @param {(v: unknown) => number|null} parseNumber read a number with a comma
 * @param {string} dataDir data folder
 * @returns {number} MB
 */
function minFree(value, parseNumber, dataDir) {
  const mb = numberSetting('storage_min_free_mb', value, parseNumber, HttpError);
  let total = 0;
  try { const st = fs.statfsSync(dataDir); total = st.blocks * st.bsize; } catch { return mb; } // not measurable: the fixed limit is enough
  if (total && mb * MB_BYTE >= total) throw new HttpError(400, `„Mindestens frei“ (${mb} MB) ist größer als die Platte (${Math.floor(total / MB_BYTE)} MB)`);
  return mb;
}
/** bytes per MB */
const MB_BYTE = 1024 * 1024;
/**
 * Text setting: text or number, never an object or a list (before, `[object Object]` ended up in the letterhead – F9b-08).
 * @param {unknown} value input
 * @param {string} key key (for the message)
 * @returns {string} trimmed text
 */
function onlyText(value, key) {
  if (value !== null && typeof value === 'object') throw new HttpError(400, `Ungültiger Wert für „${fieldLabel(key)}“`);
  return String(value ?? '').trim();
}
/** Contact for data protection questions (guests): at most this many characters */
const MAX_CONTACT_CHARS = 300;
/**
 * Contact for data protection questions (free: name, email, address; setting guest_privacy_contact) as one line without control characters –
 * it appears as text in the data protection notice of the invitation and guest page (escaped when displayed).
 * @param {unknown} value
 * @returns {string}
 */
const contactText = (value) => cutText(String(value ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim(), MAX_CONTACT_CHARS);

/**
 * Whole days between 1 and max; 0, fractions and text are invalid (400) – a period of 0 days blocked all guests at once.
 * @param {unknown} value
 * @param {number} max
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
function wholeDays(value, max, HttpError) {
  const n = Number(String(value ?? '').trim());
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `Frist: ganze Tage von 1 bis ${max}`);
  return n;
}

/**
 * Switch 0 or 1; false, `false` and everything else is invalid (400) – otherwise the app would treat `false` as on.
 * @param {unknown} value
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
function nullOrOne(value, HttpError) {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === '1' || text === 'true') return 1;
  if (text === '0' || text === 'false') return 0;
  throw new HttpError(400, 'Schalter: 0 (aus) oder 1 (an)');
}

/**
 * Validate the list of tax rates: per entry rate (0 or 1–100 %, comma allowed) and description. Empty lines are
 * dropped, and so are duplicate combinations of rate and description; an invalid rate aborts with 400.
 * @param {any} value list [{ pct, label }]
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {Array<{ pct: number, label: string }>}
 */
export function normalizeVatRates(value, HttpError) {
  if (!Array.isArray(value)) throw new HttpError(400, 'Steuersätze: Liste erwartet');
  const out = [], seen = new Set();
  for (const r of value.slice(0, MAX_VAT_RATES)) {
    const raw = String(r?.pct ?? '').trim(), label = cutText(String(r?.label ?? '').replace(/\s+/g, ' ').trim(), MAX_VAT_LABEL);
    if (raw === '' && !label) continue;
    const pct = Number(raw.replace(',', '.'));
    if (raw === '' || !Number.isFinite(pct) || !mwstInputOk(pct)) throw new HttpError(400, `${MWST_ERROR} (Zeile „${label || raw}“)`);
    if (seen.has(`${pct}|${label}`)) continue;
    seen.add(`${pct}|${label}`); out.push({ pct, label });
  }
  return out;
}

/**
 * Validate and save the usage type; returns the presets of its switches (capability check, lib/core/features.js), which the
 * caller adopts in ui.features. Data is kept when stepping down – only pages and buttons for creating things disappear.
 * @param {unknown} kindSent personal | friends | selling (the old words are accepted and saved as the new ones, layerholm/legacy/names-p4.json)
 * @param {import('./types.js').DbStatement} upsert INSERT … ON CONFLICT for settings (key, value)
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {Record<string, boolean>} presets of the switches
 * @throws {Error} HttpError 400 for an unknown usage type
 */
function usageKindCheck(kindSent, upsert, HttpError) {
  const kind = typeof kindSent === 'string' && Object.hasOwn(SETTING_VALUE_MAPS.usage_type, kindSent) ? SETTING_VALUE_MAPS.usage_type[kindSent] : kindSent;
  if (!USAGE_KINDS.some((n) => n.key === kind)) throw new HttpError(400, 'Unbekannte Nutzungsart');
  upsert.run('usage_type', JSON.stringify(kind));
  return usageDefaults(FEATURES, String(kind));
}

/** Longest stored account name for the liability confirmation */
const LIABILITY_NAME_MAX = 80;
/**
 * Save the confirmation of the liability notice for `Ich verkaufe` (who, when). The value comes only from the route
 * (lib/http/routes-table.js), never from the browser; a confirmation once saved stays.
 * @param {Record<string, any>} body settings from the route
 * @param {import('./types.js').DbStatement} upsert INSERT … ON CONFLICT for settings (key, value)
 * @returns {void}
 */
function liabilitySalesRemember(body, upsert) {
  const h = body.sale_liability;
  if (h && typeof h === 'object' && typeof h.at === 'string') upsert.run('sale_liability', JSON.stringify({ name: cutText(String(h.name || ''), LIABILITY_NAME_MAX), at: h.at }));
}

/**
 * A rate above 0 changed to 0 by hand is an answer (lib/billing/invoice-basics.js vatAnswered), unlike the factory default.
 * @param {Record<string, any>} body settings from the route
 * @param {Record<string, any>} before settings before this save
 * @param {import('./types.js').DbStatement} upsert INSERT … ON CONFLICT for settings (key, value)
 * @returns {void}
 */
function zeroRateRemember(body, before, upsert) {
  const small = 'biz_small' in body ? body.biz_small : before.biz_small; // not sent: as stored
  if ('quote_vat_pct' in body && !small && Number(before.quote_vat_pct) > 0 && !Number(String(body.quote_vat_pct ?? '').replace(',', '.'))) {
    upsert.run('vat_zero_chosen', 'true');
  }
}

/** The setup wizard is finished or skipped: the search for new versions may start. @param {any} db @param {Record<string, any>} body @returns {void} */
function wizardEndRemember(db, body) {
  if (body.setup_wizard_done) settingDelete(db, WIZARD_OPEN);
}

// Keys that setSettingsRaw reads itself outside SETTING_KEYS (usage type, interface, access, QR address, liability stamp, end of the wizard)
const OWN_KEYS = new Set(['usage_type', 'ui', 'ha_token', 'ha_token_clear', 'fritz_pass', 'fritz_pass_clear', 'qr_base', 'sale_liability', 'setup_wizard_done']);
/**
 * Rejects keys that nobody reads (typo, old German name): otherwise PUT reports 200 and the value has no effect.
 * @param {object} body body of PUT settings
 * @param {string[]} keys SETTING_KEYS
 * @returns {void} throws 400 with the key; for an old name with the new one
 */
function rejectUnknownKeys(body, keys) {
  const unknown = Object.keys(body).filter((k) => !keys.includes(k) && !OWN_KEYS.has(k));
  if (!unknown.length) return;
  const renames = /** @type {Record<string, string>} */ (SETTING_RENAMES);
  const hints = unknown.map((k) => (Object.hasOwn(renames, k) ? `${k} (heißt jetzt ${renames[k]})` : k));
  throw new HttpError(400, `Unbekannte Einstellung: ${hints.join(', ')}`);
}

/** Logo as data URL: at most ~300 KB image (Base64 is a third larger) */
const MAX_LOGO_CHARS = 400000;
/**
 * Check an IBAN including the check digits (ISO 13616, mod 97).
 * @param {string} s IBAN without spaces, uppercase
 * @returns {boolean}
 */
const ibanOk = (s) => /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) && [...(s.slice(4) + s.slice(0, 4))].map((ch) => (/[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch)).join('')
  .match(/.{1,9}/g).reduce((r, part) => Number(String(r) + part) % 97, 0) === 1;
const CLOCK = '([01]?\\d|2[0-3]):[0-5]\\d';
/** A window from a real time of day to a real one; 24:00 may end it. */
const TIME_WINDOW_RE = new RegExp(`^\\s*${CLOCK}\\s*-\\s*(${CLOCK}|24:00)\\s*$`);
/** empty or `22:00-07:00`, several separated by , or ; @param {any} s @returns {boolean} */
const isTimeWindows = (s) => !s || String(s).split(/[,;]/).every((p) => TIME_WINDOW_RE.test(p));
/**
 * Checks for the company and calculation fields (logo, bank details, VAT ID, email, VAT rate, PV window) for
 * SETTING_NORMALIZERS: per key input → stored value, error 400 on an invalid value.
 * @param {import('./types.js').HttpErrorClass} HttpError error class of the core
 * @returns {Record<string, (value: any) => any>}
 */
function createInputChecks(HttpError) {
  return {
    [ZONE_SETTING]: (value) => zoneChecked(value, HttpError),
    gateway_delete_days: (value) => wholeDays(value, MAX_GATEWAY_DAYS, HttpError),
    gateway_ip_days: (value) => wholeDays(value, MAX_GATEWAY_IP_DAYS, HttpError),
    gateway_delete_queue: (value) => nullOrOne(value, HttpError),
    gateway_rebuild_auto: (value) => nullOrOne(value, HttpError),
    guest_customers: (value) => nullOrOne(value, HttpError), shop_lead_days: (value) => shopLeadTimesText(value, HttpError),
    guest_imprint: legalText,
    guest_privacy_policy: legalText,
    /**
     * Check the logo for quote/invoice: data URL (PNG, JPEG, WebP or SVG) up to about 300 KB, empty allowed.
     * @param {unknown} value input
     * @returns {string} logo as data URL or ''
     * @throws {Error} 400 for a wrong format or too large
     */
    biz_logo: (value) => {
      const logo = String(value ?? '').trim();
      if (logo && (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > MAX_LOGO_CHARS)) throw new HttpError(400,
        'Logo: PNG, JPEG oder SVG bis 300 KB');
      return logo;
    },
    /**
     * Remove spaces from the IBAN, uppercase it and check the check digits, so that no typo ends up on the invoice.
     * @param {unknown} value input
     * @returns {string} IBAN or ''
     * @throws {Error} 400 if the check digits do not match
     */
    biz_iban: (value) => {
      const iban = String(value ?? '').replace(/\s+/g, '').toUpperCase();
      if (iban && !ibanOk(iban)) throw new HttpError(400, 'IBAN stimmt nicht (Prüfziffer). Schreibe sie noch einmal ab');
      return iban;
    },
    /**
     * Check the BIC (ISO 9362): 4 letters bank, 2 country, 2 location, optional 3 branch – goes into XRechnung/ZUGFeRD like this.
     * @param {unknown} value input
     * @returns {string} BIC without spaces, uppercase, or ''
     * @throws {Error} 400 for a wrong form
     */
    biz_bic: (value) => {
      const bic = String(value ?? '').replace(/\s+/g, '').toUpperCase();
      if (bic && !BIC_RE.test(bic)) throw new HttpError(400, 'BIC: 8 oder 11 Zeichen, z. B. COBADEFFXXX');
      return bic;
    },
    /**
     * Check the VAT ID (country code and number), without spaces and uppercase.
     * @param {unknown} value input
     * @returns {string} VAT ID or ''
     * @throws {Error} 400 for a wrong form
     */
    biz_vatid: (value) => {
      const vatId = String(value ?? '').replace(/\s+/g, '').toUpperCase();
      if (vatId && !/^[A-Z]{2}[0-9A-Z]{2,13}$/.test(vatId)) throw new HttpError(400, 'USt-IdNr.: Ländercode und Nummer, z. B. DE123456789');
      return vatId;
    },
    /**
     * Check the company email address roughly for the form name@domain.tld.
     * @param {unknown} value input
     * @returns {string} address or ''
     * @throws {Error} 400 for a wrong form
     */
    biz_email: (value) => {
      const email = String(value ?? '').trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'E-Mail-Adresse prüfen');
      return email;
    },
    /**
     * VAT rate of the calculation: 0 (small business) or 1–100 % – no silent limiting, a typo should stand out.
     * @param {unknown} value input (comma allowed, empty is refused)
     * @returns {number} rate in percent
     * @throws {Error} 400 for an invalid rate
     */
    quote_vat_pct: (value) => {
      const text = String(value ?? '').trim();
      if (!text) throw new HttpError(400, 'MwSt. in der Kalkulation: eine Zahl eintragen, 0 als Kleinunternehmer oder privat');
      const rate = Number(text.replace(',', '.'));
      if (!mwstInputOk(Number.isFinite(rate) ? rate : NaN)) throw new HttpError(400, MWST_ERROR);
      return rate;
    },
    /**
     * Check the PV time window in which printing preferably uses solar power.
     * @param {unknown} value input like 10:00-16:00
     * @returns {string} time window
     * @throws {Error} 400 for a wrong form
     */
    pv_window: (value) => {
      const timeWindow = String(value ?? '').trim();
      if (!isTimeWindows(timeWindow)) throw new HttpError(400, 'PV-Fenster im Format 10:00-16:00');
      return timeWindow;
    },
  };
}

/**
 * What createSettings registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreSettings
 * @property {() => Record<string, any>} settingsView
 * @property {() => Record<string, any>} getSettings
 * @property {() => string} settingsNote sentence about unreadable stored numbers, '' = none
 * @property {() => string[]} settingsUnreadable their keys
 * @property {(req: AppRequest | null) => string} qrBase
 * @property {(body: JsonBody) => Record<string, any>} setSettings
 */
// Values for data-style: `standard` plus the list EARLY_STYLES from public/early.js (tests/style-default-test.mjs compares both)
const STYLE_VALUES = ['standard', 'layerholm', 'glass', 'win', 'workshop', 'compact', 'contrast', 'paper', 'night', 'material', 'mac'];
/**
 * Validate the style for new devices (setting style_default).
 * @param {any} value input
 * @param {new (status: number, message: string) => Error} HttpError error class of the app (response 400)
 * @returns {string} the same value if it is a known style
 */
function normalizeStyle(value, HttpError) {
  const style = typeof value === 'string' && Object.hasOwn(SETTING_VALUE_MAPS.style_default, value) ? SETTING_VALUE_MAPS.style_default[value] : value;
  if (!STYLE_VALUES.includes(style)) throw new HttpError(400, 'Stil: unbekannter Wert');
  return style;
}
/** Printer graphic in the interface (setting ui, field gfx); the first one applies when the input is unknown */
const UI_GFX = ['graphic', 'classic'];
/**
 * The printer graphic as stored today (a page opened before the update still sends the earlier word).
 * @param {any} value input
 * @returns {string} graphic | classic
 */
function gfxWord(value) {
  const before = SETTING_JSON_MAPS.ui.values?.gfx ?? {};
  const word = typeof value === 'string' && Object.hasOwn(before, value) ? before[value] : value;
  return UI_GFX.includes(word) ? word : UI_GFX[0];
}
/**
 * Read (with cache), validate and save settings (table settings).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createSettings(core) {
  const { db, transaction, HttpError, parseNumber } = core;

  // Settings are read very often (every request, every timer). Cache, valid until the next
  // write access to the database (total_changes counts every change of this connection – including direct SQL access
  // by other modules to settings). Every caller gets its own copy, so it may change it.
  const qChanges = db.prepare('SELECT total_changes() AS n');
  const qSettings = db.prepare('SELECT key, value FROM settings');
  let settingsCache = null, settingsAt = -1;
  const numbers = numberRepair(settingsView);
  /** Is a transaction running right now? @returns {boolean} */
  const inTx = () => (transaction && transaction.active ? transaction.active() : !!db.isTransaction);
  // Read settings READ-ONLY (no copy – do not change!): for frequent small queries like functionAn,
  // so that not everything (including the logo, up to 400 KB) is copied on every check
  /**
   * All settings from the cache (do not change – otherwise take getSettings).
   * @returns {Record<string, any>} values differ by key
   */
  function settingsView() {
    /** Read all settings fresh from the database. @returns {Record<string, any>} */
    const read = () => {
      const out = {};
      for (const r of qSettings.all()) {
        try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; /* old value without JSON: take it as text */ }
      }
      return numbers.apply(out);
    };
    // do not cache during a running transaction: a ROLLBACK does not roll total_changes back,
    // otherwise a value that was never saved would stay in the cache
    if (inTx()) { settingsCache = null; return read(); }
    const n = qChanges.get().n;
    if (!settingsCache || n !== settingsAt) { settingsCache = read(); settingsAt = n; }
    return settingsCache;
  }
  /**
   * All settings as a copy (changes to it have no effect).
   * @returns {Record<string, any>} values differ by key
   */
  function getSettings() { return structuredClone(settingsView()); }
  const SETTING_KEYS = ['power_price', 'consumables_default_per_h', 'consumables_min_hours', 'failure_markup_pct', 'default_margin_pct', 'quote_hourly_rate',
    'quote_vat_pct', 'vat_rates', 'quiet_hours', 'pv_window',
    'timelapse_interval', 'timelapse_keep_days', 'biz_name', 'biz_address', 'biz_contact', 'biz_footer', 'biz_logo',
    // Invoice details (mandatory details under § 14 UStG, XRechnung)
    'biz_owner', 'biz_street', 'biz_zip', 'biz_city', 'biz_country', 'biz_email', 'biz_phone', 'biz_web', 'biz_taxno', 'biz_vatid', 'biz_small',
    'biz_iban', 'biz_bic', 'biz_bank', 'biz_holder', 'biz_pay_days', 'biz_register',
    // E-invoice: default format (xrechnung | zugferd) and text blocks for sending by email
    'einvoice_format', 'mail_templates', 'sales_channels',
    // Order calendar: from when a day counts as `voll` (full) (orders per day, print hours per printer and day)
    'cal_max_orders', 'cal_hours', 'heat_warn_count', 'heat_warn_watts', // last two: heating warning (lib/printers/heat-watch.js)
    // Dunning: days until the respective level, reminder fees, new payment term (lib/billing/dunning.js)
    'dun_days', 'dun_fees', 'dun_pay_days', 'dun_flat_fee',
    'price_check_hours', 'drying_weeks', 'hygroscopic', 'backup_keep_days', 'price_check_enabled', 'default_shipping', 'price_ki',
    'hot_dry_materials', 'ams_hum_max', 'multicolor_name', 'printer_snapshot', 'camera_gate', 'camera_gap_s', 'auto_book', 'shelf_days', 'rfid_autocreate', 'order_lead_days',
    'pv_enabled', 'feed_in_price', 'ha_grid_invert', 'ha_url', 'ha_grid_entity', 'fritz_host', 'fritz_user',
    'storage_min_free_mb', 'storage_warn_free_mb', 'storage_archive_max_mb',
    // Guests: contact for data protection questions, deletion and address of the gateway
    'guest_privacy_contact', 'guest_customers', 'guest_imprint', 'guest_privacy_policy', 'gateway_guest_delete', 'gateway_guest_address', ...GATEWAY_SETTING_KEYS,
    // Print wish: help line per material type for laypeople (lib/inventory/material-help.js), adjustable and extensible
    'material_help', 'style_default', ZONE_SETTING, ...LEAD_SETTING_KEYS, ...TARIFF_SETTING_KEYS];
  const TEXT_SETTINGS = new Set(['hygroscopic', 'hot_dry_materials', 'ha_url', 'ha_grid_entity', 'fritz_host', 'fritz_user']);
  // Interface: which features are on, printer graphic, emoji for the print animation
  /**
   * Adopt the interface settings (features, graphic, emoji, background).
   * @param {JsonBody} u input (only included fields change)
   * @returns {Record<string, any>} new value of the setting ui
   */
  function saveUi(u) {
    const cur = getSettings().ui || {};
    const out = { ...cur };
    if (u.features && typeof u.features === 'object') {
      out.features = { ...(cur.features || {}) };
      for (const [k, v] of Object.entries(featureKeysNew(u.features))) if (FEATURE_KEY_RE.test(k)) out.features[k] = !!v;
    }
    if ('gfx' in u) out.gfx = gfxWord(u.gfx);
    if ('emoji' in u) { out.emoji = [...String(u.emoji || '')].slice(0, 8).join(''); out.use_img = false; }
    if ('use_img' in u) out.use_img = !!u.use_img && !!out.emoji_img;
    if ('emoji_color' in u) out.emoji_color = u.emoji_color === 'original' ? 'original' : 'filament';
    // Background image: how strongly the layer above covers it (0 = image only … 0.9 = barely visible) and blur in px
    if ('bg_dim' in u) out.bg_dim = sliderStrict('bg_dim', u.bg_dim);
    if ('bg_blur' in u) out.bg_blur = sliderStrict('bg_blur', u.bg_blur);
    return out;
  }
  // Start of the links in QR codes and NFC chips: fixed address from the settings, otherwise the one currently called.
  // Uppercase: QR codes get smaller this way (alphanumeric mode); the app accepts /R/7 in any spelling.
  /**
   * Start of the links in QR codes (configured address, otherwise the one called), uppercase.
   * @param {AppRequest|null} req current request (for the address called)
   * @returns {string} e.g. HTTP://LAYERHOLM.HOME
   */
  const qrBase = (req) => {
    const s = String(getSettings().qr_base || '').trim().replace(/(?<!\/)\/+$/, '');
    return (s || `http://${String((req && req.headers.host) || 'localhost:3000')}`).toUpperCase();
  };
  const MAX_MAIL_TEMPLATES = 30;
  const MAIL_TEMPLATE_KINDS = ['invoice', 'cancellation', 'credit_note', 'quote'];
  // { all: "22:00-07:00", "<drucker-id>": "…" } – time windows in local time
  /**
   * Check and clean up quiet times per printer.
   * @param {any} value input (object; otherwise empty)
   * @returns {Record<string, string>}
   */
  function normalizeQuietHours(value) {
    const out = /** @type {Record<string, string>} */ ({});
    for (const [printerKey, raw] of Object.entries(value && typeof value === 'object' ? value : {})) {
      const timeWindow = String(raw ?? '').trim();
      if (!/^(all|\d+)$/.test(printerKey) || !timeWindow) continue;
      if (!isTimeWindows(timeWindow)) throw new HttpError(400, `Ruhezeit „${timeWindow}“: Format 22:00-07:00`);
      out[printerKey] = timeWindow;
    }
    return out;
  }
  // Text blocks: [{ name, kind: invoice|cancellation|credit_note|quote|alle, subject, text }] – at most 30
  /**
   * Check and clean up text blocks for emails.
   * @param {any} value input (list expected, otherwise error 400)
   * @returns {{ name: string, kind: string, subject: string, text: string }[]}
   */
  function normalizeMailTemplates(value) {
    if (!Array.isArray(value)) throw new HttpError(400, 'Textbausteine: Liste erwartet');
    return value.slice(0, MAX_MAIL_TEMPLATES).map((t) => ({ name: cutText(String(t.name || '').trim(), 60), kind: MAIL_TEMPLATE_KINDS.includes(t.kind) ? t.kind : 'all',
      subject: cutText(String(t.subject || '').replace(/[\r\n]+/g, ' ').trim(), 200), text: cutText(String(t.text || ''), 5000) })).filter((t) => t.name && t.text.trim());
  }
  /**
   * Dunning: three numbers per level (days 0–120) from a list or text `7;14;21`, refused above max.
   * @param {any} value list or text `7;14;21`
   * @param {number} max upper limit per value
   * @returns {number[]}
   */
  const dunningNumbers = (value, max) => dunningParse(value, max, false, HttpError);
  /**
   * Check and prepare individual settings; everything else: biz_* as text, TEXT_SETTINGS as text, otherwise number.
   * Per key: input (anything, from the browser) → stored value; error 400 on an invalid value.
   * @type {Record<string, (value: any) => any>}
   */
  const SETTING_NORMALIZERS = {
    quiet_hours: normalizeQuietHours,
    material_help: materialHelpNormalize,
    guest_privacy_contact: contactText, gateway_guest_address: (value) => guestAddress(value, HttpError, /** @type {any} */ (settingsView()).gateway_guest_address),
    ...createInputChecks(HttpError),
    ...STRICT_CHECKS, ...tariffChecks(HttpError),
    biz_country: (value) => (String(value ?? '').trim() ? countryTyped(value, HttpError) : 'DE'),
    dun_days: (value) => dunningNumbers(value, 120),
    // Fees for private customers: first level free, at most 5 € per level (capped together per invoice in lib/billing/dunning-fees.js)
    dun_fees: (value) => dunningFees(value, HttpError),
    // Flat fee for company/authority (§ 288 para. 5 BGB): at most 40 €, can only be lowered
    dun_flat_fee: flatFeeIn,
    // Name of the multicolor unit (lib/core/terms.js): only the four known choices, otherwise automatic
    multicolor_name: (value) => (MULTICOLOR_CHOICE.includes(String(value)) ? String(value) : 'auto'),
    einvoice_format: (value) => (value === 'zugferd' ? 'zugferd' : 'xrechnung'), storage_min_free_mb: (value) => minFree(value, parseNumber, core.DATA_DIR),
    mail_templates: normalizeMailTemplates, sales_channels: (value) => normalizeChannels(value, HttpError), style_default: (value) => normalizeStyle(value, HttpError),
    vat_rates: (value) => normalizeVatRates(value, HttpError),
  };
  /**
   * Check and prepare one setting (error 400 on an invalid value).
   * @param {string} key from SETTING_KEYS
   * @param {any} value input
   * @returns {any} text, number, list or object depending on the key
   */
  function normalizeSetting(key, value) {
    if (Object.hasOwn(SETTING_NORMALIZERS, key)) return SETTING_NORMALIZERS[key](value);
    if (key.startsWith('biz_')) return cutText(onlyText(value, key), 600);
    if (TEXT_SETTINGS.has(key)) return onlyText(value, key);
    return numberSetting(key, value, parseNumber, HttpError);
  }
  /** Field as trimmed text ('' if not included). @param {JsonBody} body @param {string} key @returns {string} */
  const trimmedIn = (body, key) => (key in body ? String(body[key]).trim() : '');
  // Home Assistant, FRITZ!Box and address for QR codes: check addresses, set credentials only if some were entered
  /**
   * Save connection settings (empty secrets keep the old value).
   * @param {JsonBody} body input of the settings
   * @param {import('./types.js').DbStatement} upsert INSERT … ON CONFLICT for settings (key, value)
   * @returns {void}
   */
  function saveConnectionSettings(body, upsert) {
    const haUrl = trimmedIn(body, 'ha_url');
    const now = /** @type {any} */ (settingsView());
    if (brokenAddress(haUrl, now.ha_url) || (haUrl && !/^https?:\/\/[\w.\-:\[\]]+(\/.*)?$/i.test(haUrl))) throw new HttpError(400,
      addressText(haUrl, 'Adresse von Home Assistant', 'http://192.168.178.50:8123', 'Adresse von Home Assistant ungültig (Beispiel: http://192.168.178.50:8123)'));
    const haEntity = trimmedIn(body, 'ha_grid_entity');
    if (haEntity && !/^sensor\.[a-z0-9_]+$/.test(haEntity)) throw new HttpError(400, 'Sensor: z. B. sensor.netzbezug (Entitäts-ID aus Home Assistant)');
    // set access key only if one was entered (empty = keep)
    if (typeof body.ha_token === 'string' && body.ha_token.trim()) upsert.run('ha_token', JSON.stringify(body.ha_token.trim()));
    if (body.ha_token_clear) settingDelete(db, 'ha_token'); if (body.fritz_pass_clear) settingDelete(db, 'fritz_pass');
    const fritzHost = trimmedIn(body, 'fritz_host');
    if (brokenAddress(fritzHost, now.fritz_host) || (fritzHost && !/^[\w.-]+(:\d+)?$/.test(fritzHost))) throw new HttpError(400,
      'FRITZ!Box-Adresse ungültig (Beispiel: fritz.box oder 192.168.178.1)');
    if (typeof body.fritz_pass === 'string' && body.fritz_pass) upsert.run('fritz_pass', JSON.stringify(body.fritz_pass));
    // fixed address for QR codes and NFC chips (empty = address under which the app is currently opened)
    if (!('qr_base' in body)) return;
    const qrBaseUrl = String(body.qr_base || '').trim().replace(/(?<!\/)\/+$/, '');
    if (brokenAddress(qrBaseUrl, now.qr_base) || (qrBaseUrl && !/^https?:\/\/[a-z0-9.\-]+(:\d{1,5})?$/i.test(qrBaseUrl))) throw new HttpError(400,
      addressText(qrBaseUrl, 'Adresse für QR-Codes', 'http://layerholm.home', QR_BASE_FORM));
    upsert.run('qr_base', JSON.stringify(qrBaseUrl));
  }
  /**
   * Save settings (without its own transaction – use setSettings for that).
   * @param {object} body only the included keys are changed
   * @returns {object} all settings afterwards
   */
  function setSettingsRaw(body) {
    rejectUnknownKeys(body, SETTING_KEYS); const upsert = settingInstruction(db); zeroRateRemember(body, settingsView(), upsert);
    // first the usage type (sets the presets of the switches), then explicitly sent switches
    if ('usage_type' in body) upsert.run('ui', JSON.stringify(saveUi({ features: usageKindCheck(body.usage_type, upsert, HttpError) })));
    if (body.ui && typeof body.ui === 'object') upsert.run('ui', JSON.stringify(saveUi(body.ui)));
    liabilitySalesRemember(body, upsert); saveConnectionSettings(body, upsert); wizardEndRemember(db, body); // liability: the route sets name and time
    for (const key of SETTING_KEYS) {
      if (key in body) upsert.run(key, JSON.stringify(normalizeSetting(key, body[key])));
    }
    return getSettings();
  }
  // all or nothing: if a check fails (e.g. IBAN), nothing of the details before it stays saved either
  /**
   * Returns all settings afterwards.
   * @param {JsonBody} body only the included keys are changed
   * @returns {Record<string, any>} all settings afterwards
   */
  const setSettings = (body) => { transaction(() => setSettingsRaw(body)); zoneAfterSave(db, body); return getSettings(); };

  Object.assign(core, /** @satisfies {CoreSettings} */ ({ settingsView, getSettings, settingsNote: numbers.note, settingsUnreadable: numbers.keys, qrBase, setSettings }));
}

/**
 * What createSettingsForBrowser registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreSettingsForBrowser
 * @property {(src: Record<string, any>, me?: import("./types.js").AppUser | null) => Record<string, any>} publicSettings
 */
/** Are guests stored? @param {any} db @returns {boolean} */
function guestsStored(db) {
  if (!db?.prepare("SELECT 1 FROM sqlite_master WHERE name = 'gateway_guests'").get()) return false;
  return Boolean(db.prepare('SELECT 1 FROM gateway_guests LIMIT 1').get());
}
/**
 * Settings for the browser: remove secrets (only `ist gesetzt` (is set)), admin parts only for admins.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createSettingsForBrowser(core) {
  // Settings for the browser: secrets out (only a flag that it is set), plus parts that have their own admin routes.
  const ADMIN_PARTS = ['offsite', 'offsite_status', 'complete_plan', 'complete_status', 'backup_levels', 'backup_nas_space', 'receipt_archive', 'receipt_archive_status',
    'receipt_archive_targets', 'receipt_archive_delete', 'ha_export', 'ha_export_ids', 'spoolman_api', 'ntfy_topic', 'tg_chat', 'tg_group', 'tg_group_name',
      'tg_group_pending', 'start_pages',
      'ams_answers', 'ams_hand', 'hotend_holds', 'tab_bars', 'glance_layout', 'chart_types', 'report_ways', 'device_id', oldSettingName('device_id'), 'installation_id',
      'backup_encryption', 'waiting_snooze', 'backup_receipts_full', OFFSET_SETTING, 'next_print_state', 'pickup_state', // identifiers: only the server needs them (A9d-04)
      'https_app', // file paths on this computer: the settings page reads them from its own route (auth/https)
      'last_import', 'share_copies']; // bookkeeping of the server, grows with the data (every id of an import): never sent along
  /**
   * Settings for the browser: without secrets, for non-admins without admin parts.
   * @param {Record<string, any>} src all settings
   * @param {import('./types.js').AppUser|null} [me] signed-in user: what each role gets stands in lib/core/settings-audience.js
   * @returns {Record<string, any>}
   */
  function publicSettings(src, me = null) {
    const s = { ...src };
    for (const k of Object.keys(s)) if (SECRET_KEY.test(k)) { s[`${k}_set`] = !!s[k]; delete s[k]; }
    for (const k of ADMIN_PARTS) delete s[k];
    s.time_zone_active = zoneActive(s[ZONE_SETTING]);
    s.material_help_default = MATERIAL_HELP_DEFAULT; // default of the material help (the settings page for printing for others shows it)
    s.vat_answered = vatAnswered(src); // "I sell" asks for the tax rate only while this is false (public/usage-kind.js)
    if (me?.role === 'admin') s.guest_data = guestsStored(core.db); // the guests tab stays while there is guest data (public/router.js)
    // who reads which key: lib/core/settings-audience.js (no tax number, bank details or device addresses for `Nur ansehen`)
    for (const k of Object.keys(s)) if (!settingFor(k, me)) delete s[k];
    // the fields of these show a note: the stored value could not be read, the default counts
    if (!me || me.role === 'admin') s.unreadable_settings = core.settingsUnreadable?.() ?? [];
    return s;
  }

  Object.assign(core, /** @satisfies {CoreSettingsForBrowser} */ ({ publicSettings }));
}
