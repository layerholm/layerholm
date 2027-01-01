// Basics of the invoices (lib/billing/invoice.js): document types, tax modes, countries, small helpers – without a database.
// Tax-free deliveries abroad (3D prints are goods → delivery, not service):
//  K = intra-community supply to a company with a VAT ID in another EU country (§ 4 Nr. 1b, § 6a UStG)
//  G = export supply to a country outside the EU (§ 4 Nr. 1a, § 6 UStG)
// No tax advice.
import fs from 'node:fs';
import { splitAddress } from '../db/schema.js';
import { round2, jsonOr } from '../util/util.js';
import { netFromGrossRaw } from './money-rules.js';
import { cutText } from '../../shared/cut-text.js';
import { legacyNamesOf } from '../library/library-legacy.js';

/**
 * Net from gross, rounded to the cent – the one rule for invoices, credit notes, tax notices and the board
 * (audit run 8, J8-05: it used to appear four times in the code). Without a tax rate the amount stays.
 * @param {number} gross Gross amount in €
 * @param {number} rate Tax rate in %
 * @returns {number}
 */
export const netOutGross = (gross, rate) => round2(netFromGrossRaw(gross, rate));

/** Document types: title and code in the e-invoice (380 = invoice, 381 = credit note/correction) */
export const TYPES = { invoice: { title: 'Rechnung', code: '380' }, cancellation: { title: 'Stornorechnung', code: '381' }, credit_note: { title: 'Gutschrift', code: '381' } };
/**
 * Value of a field of a frozen receipt that older receipts store under an old name (layerholm/legacy/aliases-p5.tsv, kind json-key).
 * @param {Record<string, any>|null|undefined} doc frozen receipt or one of its blocks
 * @param {string} name current field name
 * @returns {unknown}
 */
export const frozenField = (doc, name) => doc?.[name] ?? doc?.[legacyNamesOf('json-key', name)[0]];
/** Words of frozen documents from before the beta -> the words of today */
const FROZEN = JSON.parse(fs.readFileSync(new URL('./legacy/frozen-words.json', import.meta.url), 'utf8'));
/**
 * A word of a frozen document in today's form; any other value stays.
 * @param {'type'|'customer_type'} kind
 * @param {unknown} word stored word
 * @returns {string}
 */
export const frozenWord = (kind, word) => String(Object.hasOwn(FROZEN[kind], String(word)) ? FROZEN[kind][String(word)] : word);
/**
 * Document type in the English words, also for a frozen document that still carries the German word.
 * @param {unknown} type stored type
 * @returns {string}
 */
export const docType = (type) => frozenWord('type', type);
/**
 * The German word of a type, for output that keeps the German words (the information for the customer, Art. 15 GDPR).
 * @param {unknown} type stored type
 * @returns {string}
 */
export const docTypeGerman = (type) => Object.keys(FROZEN.type).find((old) => FROZEN.type[old] === docType(type)) ?? String(type);
/**
 * A frozen receipt with its type in the English word (an old one carries the German word; the stored text is not changed).
 * @param {any} data receipt data, may be null
 * @returns {any}
 */
export function withDocType(data) {
  return data && data.type && docType(data.type) !== data.type ? { ...data, type: docType(data.type) } : data;
}
export const SMALL_HINT = 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmer).';
/** Small-amount invoice up to this gross amount (§ 33 UStDV): without recipient and tax number; § 34a sentence 2 keeps that for small businesses */
export const SMALL_AMOUNT = 250;
/** the same credit note or payment within this many seconds counts as sent twice (409) */
export const DUPLICATE_SECONDS = 10;
/** Amounts count as equal if they are at most this far apart (just under half a cent) */
export const HALF_CENT = 0.004;
export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
export const VAT_ID_RE = /^[A-Z]{2}[0-9A-Z]{2,13}$/;
/** Payment methods to choose from */
export const METHODS = ['Überweisung', 'Bar', 'PayPal', 'Karte', 'Verrechnung', 'Sonstiges'];
// XI = Northern Ireland: for deliveries of goods treated like an EU country for VAT (Windsor Framework)
const EU = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO',
  'SE', 'SI', 'SK', 'XI']);
export const TAX_MODES = {
  S: { label: 'mit deutscher Umsatzsteuer' },
  K: { label: 'steuerfreie innergemeinschaftliche Lieferung', hint: 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1b i. V. m. § 6a UStG).',
    code: 'VATEX-EU-IC', reason: 'Innergemeinschaftliche Lieferung' },
  G: { label: 'steuerfreie Ausfuhrlieferung', hint: 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1a i. V. m. § 6 UStG).', code: 'VATEX-EU-G', reason: 'Ausfuhr in ein Drittland' },
};
/**
 * Returns true for a tax-free delivery (K, G)
 * @param {string} mode Tax mode
 * @returns {boolean} true for a tax-free delivery (K, G)
 */
export const isTaxFree = (mode) => mode === 'K' || mode === 'G';

/**
 * Has the question about the tax rate been answered? Small business, a rate above 0, or 0 chosen on purpose (vat_zero_chosen:
 * a stored rate was changed to 0). The factory default 0 alone counts as never answered.
 * @param {Record<string, any>} settings all settings
 * @returns {boolean}
 */
export const vatAnswered = (settings) => smallBusiness(settings) || Number(settings.quote_vat_pct) > 0 || !!settings.vat_zero_chosen;

/** Small business under § 19 UStG: no VAT anywhere, whatever is stored. @param {Record<string, any>} settings @returns {boolean} */
export const smallBusiness = (settings) => ['1', 'on', 'true'].includes(String(settings.biz_small));

/** Whether a stored rate is entered (empty = not set, 0 = deliberately without VAT). @param {number|string|null|undefined} rate @returns {boolean} */
const rateSet = (rate) => rate !== null && rate !== undefined && rate !== '';
/**
 * VAT rate of a project in % including its origin. Precedence: own rate of the order (calculation or 'issue
 * invoice' window) › default of the customer (customer card) › setting quote_vat_pct; unreadable = 0. A small business (setting
 * biz_small) gets 0 %; the stored rates stay for later.
 * @param {{ quote_vat?: number|string|null }} project Project
 * @param {{ quote_vat_pct?: number|string|null }} settings Settings
 * @param {{ vat_pct?: number|string|null }|null} [customer] Customer of the project
 * @returns {{ rate: number, source: 'project'|'customer'|'setting' }}
 */
export function mwstWithSource(project, settings, customer = null) {
  if (smallBusiness(settings)) return { rate: 0, source: 'setting' };
  if (rateSet(project.quote_vat)) return { rate: Number(project.quote_vat) || 0, source: 'project' };
  if (customer && rateSet(customer.vat_pct)) return { rate: Number(customer.vat_pct) || 0, source: 'customer' };
  return { rate: Number(settings.quote_vat_pct) || 0, source: 'setting' };
}
/**
 * VAT rate of a project in % (for precedence see mwstWithSource).
 * @param {{ quote_vat?: number|string|null }} project Project
 * @param {{ quote_vat_pct?: number|string|null }} settings Settings
 * @param {{ vat_pct?: number|string|null }|null} [customer] Customer of the project
 * @returns {number}
 */
export const vatRate = (project, settings, customer = null) => mwstWithSource(project, settings, customer).rate;
// Range of a VAT rate: no state levies over 100 %, and a rate under 1 % is almost certainly a typo
// ('0,19' instead of 19) – an invoice issued with it would be finalized and could only be corrected by cancellation.
const MWST_MIN = 1;
export const MWST_MAX = 100;
/**
 * Is the rate suitable for an invoice with VAT (1–100 %)?
 * @param {number} rate Rate in %
 * @returns {boolean}
 */
export const vatRateOk = (rate) => Number.isFinite(rate) && rate >= MWST_MIN && rate <= MWST_MAX;
/**
 * Check a stored rate (calculation, setting): empty, 0 (small business) or 1–100 %.
 * @param {number|null} rate Rate in % (null = empty)
 * @returns {boolean}
 */
export const mwstInputOk = (rate) => rate === null || rate === 0 || vatRateOk(rate);
/** Message for an invalid tax rate */
export const MWST_ERROR = `Steuersatz ungültig. Erlaubt sind 0 % (keine MwSt.) oder ${MWST_MIN} bis ${MWST_MAX} %`;
/**
 * Plain number for CSV cells: two decimals and a comma, first rounded commercially (1.005 → '1,01', not '1,00'). Amounts people read: formatEuro (util.js).
 * @param {number} value
 * @returns {string} '12,30'
 */
export const euroText = (value) => (Number.isFinite(round2(value)) ? round2(value) : value).toFixed(2).replace('.', ',');
/** Read JSON; broken text yields the fallback value. @template T @param {string} text @param {T} fallback @returns {any|T} */
export const parseJsonOr = (text, fallback) => jsonOr(text, fallback);

/**
 * Does the VAT ID match the country? (Greece uses the prefix EL)
 * @param {string|null|undefined} id
 * @param {string} country ISO code
 * @returns {boolean}
 */
const vatIdFits = (id, country) => {
  const prefix = String(id || '').slice(0, 2);
  return VAT_ID_RE.test(String(id || '')) && (prefix === country || (country === 'GR' && prefix === 'EL'));
};
/**
 * Suggestion and check of the tax mode for a customer: E (small business), S, K or G.
 * @param {import('../core/types.js').HttpErrorClass} HttpError  comes from the server
 * @param {object} sellerInfo   seller()
 * @param {object} buyerInfo    buyer()
 * @param {string} [wanted]     wanted mode; empty = suggestion
 * @returns {string}
 */
export function taxModeFor(HttpError, sellerInfo, buyerInfo, wanted = '') {
  if (sellerInfo.small) return 'E';
  const country = buyerInfo.country || 'DE';
  const euB2B = country !== 'DE' && EU.has(country) && vatIdFits(buyerInfo.vat_id, country);
  const isExport = !EU.has(country);
  const mode = wanted || (euB2B ? 'K' : isExport ? 'G' : 'S');
  if (mode === 'K' && !euB2B) {
    throw new HttpError(400, 'Steuerfreie innergemeinschaftliche Lieferung geht nur an eine Firma in einem anderen EU-Land mit gültiger USt-IdNr. '
      + '(Kundenkarte: Land und USt-IdNr.)');
  }
  if (mode === 'G' && !isExport) throw new HttpError(400, 'Steuerfreie Ausfuhr geht nur bei einem Kunden außerhalb der EU');
  // for intra-community supplies the seller's own VAT ID is mandatory (§ 14a UStG); for export only XRechnung requires it
  if (mode === 'K' && !sellerInfo.vatid) {
    throw new HttpError(400, 'Für steuerfreie Lieferungen in andere EU-Länder brauchst du eine eigene USt-IdNr. (Rechnungsangaben). '
      + 'Beantrage sie beim Bundeszentralamt für Steuern');
  }
  if (!['S', 'K', 'G'].includes(mode)) throw new HttpError(400, 'Unbekannte Steuerart');
  return mode;
}
// Country as ISO code (XRechnung requires it, BR-CL-14); names are translated. Unknown → fallback
// (when saving the customer card, null = reject, so that the input does not silently become 'DE')
const COUNTRY_NAMES = { deutschland: 'DE', germany: 'DE', österreich: 'AT', oesterreich: 'AT', austria: 'AT', schweiz: 'CH', switzerland: 'CH', liechtenstein: 'LI',
  niederlande: 'NL', holland: 'NL', netherlands: 'NL', belgien: 'BE', belgium: 'BE', frankreich: 'FR', france: 'FR', italien: 'IT', italy: 'IT', luxemburg: 'LU',
  polen: 'PL', poland: 'PL', dänemark: 'DK', daenemark: 'DK', denmark: 'DK', tschechien: 'CZ', 'tschechische republik': 'CZ', spanien: 'ES', spain: 'ES',
  portugal: 'PT', griechenland: 'GR', greece: 'GR', schweden: 'SE', sweden: 'SE', finnland: 'FI', finland: 'FI', irland: 'IE', ireland: 'IE',
  ungarn: 'HU', hungary: 'HU', slowakei: 'SK', slowenien: 'SI', kroatien: 'HR', rumänien: 'RO', rumaenien: 'RO', bulgarien: 'BG', estland: 'EE',
  lettland: 'LV', litauen: 'LT', malta: 'MT', zypern: 'CY', norwegen: 'NO', norway: 'NO', island: 'IS', 'vereinigtes königreich': 'GB', großbritannien: 'GB',
  grossbritannien: 'GB', england: 'GB', 'united kingdom': 'GB', uk: 'GB', nordirland: 'XI', usa: 'US', 'vereinigte staaten': 'US', 'united states': 'US',
  kanada: 'CA', canada: 'CA', türkei: 'TR', tuerkei: 'TR', japan: 'JP', china: 'CN', australien: 'AU', australia: 'AU' };
// Deviating codes: EL (Greece in VAT ID) → GR, UK → GB
const CODE_FIX = { EL: 'GR', UK: 'GB' };
/**
 * Country (code or name) → ISO code; unknown → fallback.
 * @param {unknown} value
 * @param {string|null} [fallback] Result for unknown values
 * @returns {string|null}
 */
export const countryCode = (value, fallback = 'DE') => {
  const text = String(value || '').trim();
  if (!text) return fallback;
  if (/^[A-Za-z]{2}$/.test(text)) { const code = text.toUpperCase(); return CODE_FIX[code] || code; }
  return COUNTRY_NAMES[text.toLowerCase()] || fallback;
};
/**
 * Country as typed into a form → ISO code; an unknown one is refused, so no wrong code gets onto an invoice.
 * @param {unknown} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {string}
 * @throws {HttpError} 400 on an unknown country
 */
export const countryTyped = (value, HttpError) => {
  const code = countryCode(value, null);
  if (!code) throw new HttpError(400, `Land „${cutText(String(value), 40)}“ nicht erkannt. Als Kürzel eintragen (z. B. AT, CH, FR, US)`);
  return code;
};
/** Country from the prefix of a VAT ID (if the customer card has no country), otherwise null. @param {string|null|undefined} vat @returns {string|null} */
export const vatCountry = (vat) => {
  const prefix = String(vat || '').slice(0, 2).toUpperCase();
  const code = CODE_FIX[prefix] || prefix;
  return /^[A-Z]{2}$/.test(code) && /\d/.test(String(vat).slice(2)) ? code : null;
};
/**
 * Street/ZIP/city; if street and city are missing, split them from the old free-text address.
 * @param {string|null} street
 * @param {string|null} zip
 * @param {string|null} city
 * @param {string|null} freeText
 * @returns {{ street: string, zip: string, city: string }}
 */
export function streetZipCity(street, zip, city, freeText) {
  if (street || city || !freeText) return { street: street || '', zip: zip || '', city: city || '' };
  const parts = splitAddress(freeText);
  return { street: parts.street || '', zip: parts.zip || '', city: parts.city || '' };
}
/**
 * Returns the date `days` days later.
 * @param {string} ymd 'JJJJ-MM-TT' (ISO date)
 * @param {number} days
 * @returns {string} date `days` days later
 */
export { addDays } from '../util/time-units.js';
