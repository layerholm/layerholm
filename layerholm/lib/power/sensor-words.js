// What a Home Assistant state reads like: numbers in German format with their unit, on/off as a word that fits the device class.
import { TZ } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

/** Domains whose state is read only as on or off */
const ON_OFF_DOMAINS = new Set(['binary_sensor', 'input_boolean']);
/** device_class of Home Assistant → [word for "on", word for "off"] */
const WORDS = {
  door: ['Offen', 'Zu'], garage_door: ['Offen', 'Zu'], window: ['Offen', 'Zu'], opening: ['Offen', 'Zu'], lock: ['Entsperrt', 'Gesperrt'],
  motion: ['Bewegung', 'Keine Bewegung'], moving: ['In Bewegung', 'Steht'], vibration: ['Vibration', 'Ruhig'], sound: ['Geräusch', 'Still'],
  occupancy: ['Belegt', 'Frei'], presence: ['Da', 'Weg'], smoke: ['Rauch', 'Kein Rauch'], gas: ['Gas', 'Kein Gas'],
  carbon_monoxide: ['CO erkannt', 'Kein CO'], moisture: ['Nass', 'Trocken'], problem: ['Problem', 'In Ordnung'], safety: ['Unsicher', 'Sicher'],
  tamper: ['Sabotage', 'In Ordnung'], heat: ['Heiß', 'Normal'], cold: ['Kalt', 'Normal'], light: ['Hell', 'Dunkel'],
  battery: ['Batterie schwach', 'Batterie gut'], battery_charging: ['Lädt', 'Lädt nicht'], connectivity: ['Verbunden', 'Getrennt'],
  update: ['Update bereit', 'Aktuell'], running: ['Läuft', 'Steht'], plug: ['Eingesteckt', 'Ausgesteckt'], power: ['Strom da', 'Kein Strom'],
};
const PLAIN_WORDS = ['An', 'Aus'];
/** A decimal number as Home Assistant writes it (no hex, no "Infinity") */
const NUMBER_RE = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const DECIMALS = 2;
/** Longer text states are cut */
const TEXT_MAX = 40;

/** Number in German format with at most two decimals, keeping the decimals Home Assistant sends. @param {string} raw @returns {string} */
function numberText(raw) {
  const decimals = Math.min(DECIMALS, (/\.(\d+)/.exec(raw)?.[1] || '').length);
  return Number(raw).toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: DECIMALS });
}

/**
 * The value as a person reads it. "unavailable" and "unknown" are not values and are handled before.
 * @param {string} entity entity id
 * @param {{ state: unknown, attributes?: Record<string, any> }} found state from Home Assistant
 * @returns {string}
 */
export function valueText(entity, found) {
  const raw = String(found.state).trim(), attributes = found.attributes || {};
  if (ON_OFF_DOMAINS.has(entity.split('.')[0]) && (raw === 'on' || raw === 'off')) {
    return (WORDS[/** @type {keyof typeof WORDS} */ (attributes.device_class)] || PLAIN_WORDS)[raw === 'on' ? 0 : 1];
  }
  if (attributes.device_class === 'timestamp' && Number.isFinite(Date.parse(raw))) return new Date(raw).toLocaleString('de-DE', { timeZone: TZ });
  const unit = cutText(String(attributes.unit_of_measurement || '').trim(), TEXT_MAX);
  const text = NUMBER_RE.test(raw) ? numberText(raw) : cutText(raw, TEXT_MAX);
  return unit ? `${text} ${unit}` : text;
}
