// The guest information (Art. 15) in the German format of the time before the English names: German keys for guests whose page does not send X-Guest-Dialect.
// Input: the raw data of lib/info.js with the German wire keys (keysToWire9). Entry: guestInfo(...) -> object, infoText(object) -> text. Kept as it was; do not extend.
import { MS_PER_SEC, makeReadableBy, readable, textLines } from '../lib/info-readable.js';
import { keysToWire9 } from '../lib/sync-names.js';

/** Keys whose numeric value is Unix seconds */
const TIME_KEY = new Set(['angelegt_am', 'letzte_anmeldung', 'laeuft_ab_am', 'gueltig_bis', 'konto_laeuft_ab_am', 'benutzt_am', 'created_at', 'last_seen',
  'abholbereit_am', 'geaendert_am', 'erzeugt_am', 'abgeholt_am', 'zeit']);
/** Technical keys and their understandable names */
const RENAME = /** @type {Record<string, string>} */ ({ 'aussen': 'von_ausserhalb_des_heimnetzes', mfa: 'mit_zwei_faktor_angemeldet', scan_status: 'virenpruefung',
  app_status: 'pruefung_durch_werkstatt', groesse: 'groesse_in_byte', 'zwei_faktor': 'zwei_faktor_eingerichtet', created_at: 'angelegt_am', last_seen: 'zuletzt_benutzt_am' });
/** Fields that the database delivers as 0 or 1 and that mean yes or no */
const YES_NO = new Set(['aussen', 'mfa', 'aktiv', 'dauerhaft']);
/** Values that a human can read */
const VALUES = /** @type {Record<string, Record<string, string>>} */ ({
  virenpruefung: { clean: 'geprüft, nichts gefunden', skipped: 'nicht geprüft', error: 'Prüfung nicht möglich' },
  pruefung_durch_werkstatt: { open: 'noch offen', checked: 'geprüft', rejected: 'abgelehnt' },
  art: { login_ok: 'Anmeldung', account_created: 'Konto angelegt' },
  status: { active: 'aktiv', blocked: 'gesperrt' },
});

/** The format of the readable data (German keys) */
const FORMAT = /** @type {import('../lib/info-readable.js').ReadableFormat} */ ({ timeKeys: TIME_KEY, rename: RENAME, yesNo: YES_NO, values: VALUES, suffix: '_lesbar',
  only: { name: 'art', key: 'anmeldeprotokoll' } });

/**
 * Make data of the gateway readable: times as ISO text (with '…_lesbar' next to it), technical keys and values in German.
 * @param {any} value
 * @param {string} zone
 * @param {string} [key] key under which the value stands
 * @returns {any}
 */
export function readableMachen(value, zone, key = '') {
  return makeReadableBy(FORMAT, value, zone, key);
}

/**
 * The deadlines of the data access report in words.
 * @param {number} deleteDays
 * @param {number} ipDays
 * @returns {Record<string, any>}
 */
function deadlinesText(deleteDays, ipDays) {
  return {
    loesch_tage: deleteDays, ip_tage: ipDays,
    konto: 'Dein Konto gilt so lange, wie bei der Einladung festgelegt (gerechnet ab dem Einlösen der Einladung). Läuft es ab, löscht die Pforte es '
      + `${deleteDays} Tage danach samt Wünschen, Nachrichten und Dateien. Ein dauerhaftes Konto läuft nicht ab.`,
    wuensche: `Abgeschlossene Wünsche (abgeholt, abgelehnt, zurückgezogen) löscht die Pforte ${deleteDays} Tage nach dem Abschluss.`,
    internetadressen: `Deine Internetadresse steht zum Schutz der Anmeldung ${ipDays} Tage im Anmeldeprotokoll der Pforte, dann löscht die Pforte sie.`,
    sitzungen: 'Eine Anmeldung von außerhalb des Heimnetzes gilt höchstens 12 Stunden (nach 2 Stunden ohne Nutzung endet sie früher), im Heimnetz 7 Tage.',
    dateien: 'Dateien ohne Wunsch löscht die Pforte nach 24 Stunden, nicht abgeholte nach 7 Tagen.',
    ereignisse: 'Meldungen der Pforte an die App (nur Nummern, kein Name) bleiben bis zu 30 Tage nach der Übernahme durch die App.',
  };
}

/**
 * The data access report with frame and readable data.
 * @param {{ roh: Record<string, any>, werkstatt: string, kontakt: string, deleteDays: number, ipDays: number, zone: string, nowSec: number }} p
 * @returns {Record<string, any>}
 */
export function guestInfo({ roh: raw, werkstatt: workshop, kontakt: contact, deleteDays, ipDays, zone, nowSec }) {
  return {
    art: 'Auskunft nach Art. 15 DSGVO (Gast-Pforte)',
    erstellt: new Date(nowSec * MS_PER_SEC).toISOString(),
    erstellt_lesbar: readable(nowSec, zone),
    verantwortlich: { werkstatt: workshop || 'Nicht eingetragen',
      kontakt: contact || 'Kein Kontakt für Datenschutzfragen eingetragen. Frag die Person, die dich eingeladen hat.' },
    zwecke: ['Deine Druckwünsche bearbeiten und dir den Stand zeigen', 'Dein Konto verwalten (Anmeldung, Ablauf, Sperre)',
      'Die Pforte vor Missbrauch schützen (Internetadresse, Fehlversuche)'],
    empfaenger: 'Die Werkstatt, die diese Pforte betreibt (ihre App holt deine Wünsche, Nachrichten, Fotos und Dateien ab). Keine Werbung, kein Verkauf. '
      + 'Hat die Werkstatt Meldungen über Telegram, ntfy, E-Mail oder Webhooks eingeschaltet, sehen diese Dienste den Text der Meldung. Darin kann der Titel eines '
      + 'Wunschs vorkommen, deinen Namen setzt die App nicht ein. '
      + 'Bei Zugang von außen sehen Dienste dazwischen Daten: der Vermittler vor der Pforte beim Betreiber (Reverse-Proxy), der Anbieter, der den Namen der Adresse '
      + 'in die Internetadresse der Werkstatt übersetzt (DynDNS-Anbieter; er sieht die Adresse der Werkstatt, nicht deine), und die Stelle, die das Zertifikat für die '
      + 'verschlüsselte Verbindung ausstellt (Zertifizierungsstelle, z. B. Let\'s Encrypt; sie sieht den Namen der Adresse, Zertifikate sind öffentlich protokolliert).',
    fristen: deadlinesText(deleteDays, ipDays),
    rechte: 'Du kannst Auskunft verlangen (das ist diese Datei), falsche Angaben berichtigen lassen, die Löschung oder Einschränkung verlangen, widersprechen '
      + 'und deine Daten in einem gängigen Format erhalten. Dein Konto kannst du jederzeit selbst löschen („Mein Konto“).',
    beschwerde: 'Du kannst dich bei der Datenschutz-Aufsichtsbehörde deines Bundeslands beschweren.',
    pforte: readableMachen(raw, zone),
    hinweis: 'Die Auskunft zeigt nur den Teil in der Pforte. Was die Werkstatt in ihrer App zu dir gespeichert hat (angenommene Wünsche, Projekte), '
      + 'bekommst du auf Anfrage direkt von der Werkstatt.',
  };
}

/** Words in keys that should appear with an umlaut in the text */
const WORD = /** @type {Record<string, string>} */ ({ gueltig: 'gültig', 'laeuft': 'läuft', groesse: 'Größe', ausserhalb: 'außerhalb',
  heimnetzes: 'Heimnetzes', faktor: 'Faktor', byte: 'Byte', werkstatt: 'Werkstatt', 'pruefung': 'prüfung',
  virenpruefung: 'Virenprüfung',
  gezaehlt: 'gezählt', ueber: 'über', fuer: 'für', ref: 'nummer', wuensche: 'wünsche', einladungen: 'einladungen', nachrichten: 'nachrichten', loesch: 'lösch', zaehler: 'zähler',
  dateien: 'dateien', lose: 'lose', geaendert: 'geändert', abgeschlossen: 'abgeschlossen', geloescht: 'gelöscht', stuecke: 'stücke', teile: 'teile' });
/** Key as a label. @param {string} k @returns {string} */
const caption = (k) => { const t = k.split('_').map((w) => WORD[w] || w).join(' '); return t.charAt(0).toUpperCase() + t.slice(1); };

/** The format of the text */
const TEXT_FORMAT = /** @type {import('../lib/info-readable.js').TextFormat} */ ({ suffix: '_lesbar', none: 'keine', yes: 'ja', no: 'nein', caption });

/**
 * The lines "key: value" for the text.
 * @param {string} k
 * @param {any} v
 * @param {string} indent
 * @param {Record<string, any>} [siblings] the other fields of the entry (for the readable time)
 * @returns {string[]}
 */
function lines(k, v, indent, siblings = {}) {
  return textLines(TEXT_FORMAT, k, v, indent, siblings);
}

/**
 * The data access report as readable text (instead of JSON).
 * @param {Record<string, any>} a result of guestInfo
 * @returns {string}
 */
export function infoText(a) {
  const head = [a.art, `Erstellt: ${a.erstellt_lesbar}`, '', `Verantwortlich: ${a.verantwortlich.werkstatt}`, `Kontakt für Datenschutzfragen: ${a.verantwortlich.kontakt}`, '',
    'Wofür deine Daten gebraucht werden:', ...a.zwecke.map((/** @type {string} */ z) => `- ${z}`), '', `Wer sie bekommt: ${a.empfaenger}`, '', 'Wie lange sie gespeichert bleiben:',
    ...Object.entries(a.fristen).filter(([k]) => !['loesch_tage', 'ip_tage'].includes(k)).map(([k, v]) => `- ${caption(k)}: ${v}`), '',
    `Deine Rechte: ${a.rechte}`, a.beschwerde, '', 'Deine Daten in der Pforte:'];
  const data = Object.entries(a.pforte).flatMap(([k, v]) => lines(k, v, '  ', a.pforte));
  return `${[...head, ...data, '', a.hinweis].join('\n')}\n`;
}

/**
 * Entry for the gateway: the raw data with English keys goes in, the German format comes out.
 * @param {{ raw: Record<string, any>, workshop: string, contact: string, deleteDays: number, ipDays: number, zone: string, nowSec: number }} p
 * @returns {Record<string, any>}
 */
export function guestInfoGerman({ raw, workshop, contact, deleteDays, ipDays, zone, nowSec }) {
  return guestInfo({ roh: /** @type {Record<string, any>} */ (keysToWire9(raw)), werkstatt: workshop, kontakt: contact, deleteDays, ipDays, zone, nowSec });
}
