// The guest's information about their data in the gateway, made readable (Art. 15 GDPR): times as ISO text plus German text, understandable keys, and the frame the
// app adds to its own information (purposes, recipients, deadlines per kind of data, rights, right to complain). The raw data comes from lib/info.js and never
// contains check values or secrets. The keys are English, the texts are German (the guest reads them). Guests whose page does not send X-Guest-Dialect get the
// German keys from gateway/legacy/info-guest-de.js.
// Entry: guestInfo({ raw, workshop, contact, deleteDays, ipDays, zone, nowSec }) -> object; infoText(object) -> readable text for ?format=text.

import { MS_PER_SEC, makeReadableBy, readable, textLines } from './info-readable.js';
import { plural } from './helpers.js';

/** Keys whose number is Unix seconds */
const TIME_KEY = new Set(['account_created_at', 'last_login', 'expires_at', 'valid_until', 'account_expires_at', 'used_at', 'created_at', 'last_seen',
  'ready_for_pickup_at', 'changed_at', 'generated_at', 'picked_up_at', 'time']);
/** Technical keys and their understandable names */
const RENAME = /** @type {Record<string, string>} */ ({ outside: 'from_outside_home_network', mfa: 'signed_in_with_two_factor', scan_status: 'virus_check',
  app_status: 'workshop_check', size_bytes: 'size_in_bytes', two_factor: 'two_factor_set_up' });
/** Fields the database delivers as 0 or 1 that mean yes or no */
const YES_NO = new Set(['outside', 'mfa', 'active', 'permanent']);
/** Words a person can read (by the renamed key) */
const VALUES = /** @type {Record<string, Record<string, string>>} */ ({
  virus_check: { clean: 'geprüft, nichts gefunden', skipped: 'nicht geprüft', error: 'Prüfung nicht möglich' },
  workshop_check: { open: 'noch offen', checked: 'in der Werkstatt angekommen', rejected: 'Abgelehnt' },
  kind: { login_ok: 'Anmeldung', account_created: 'Konto angelegt' },
  status: { active: 'Aktiv', blocked: 'Gesperrt' },
});
/** German labels of the keys for the text format (a key without a label is shown as its words, capitalized) */
const CAPTIONS = /** @type {Record<string, string>} */ ({
  account: 'Konto', invitations: 'Einladungen', sessions: 'Sitzungen', wishes: 'Wünsche', loose_files: 'Lose Dateien', loose_photos: 'Lose Fotos',
  login_log: 'Anmeldeprotokoll', failed_attempts_counted: 'Fehlversuche gezählt', open_events: 'Offene Ereignisse', notice: 'Hinweis',
  name: 'Name', status: 'Status', account_created_at: 'Angelegt am', last_login: 'Letzte Anmeldung', expires_at: 'Läuft ab am', permanent: 'Dauerhaft',
  has_strong_password: 'Starkes Kennwort', recovery_codes: 'Ersatzcodes', valid_until: 'Gültig bis', account_expires_at: 'Konto läuft ab am', active: 'Aktiv',
  used_at: 'Benutzt am', created_at: 'Angelegt am', last_seen: 'Zuletzt benutzt am', ref: 'Nummer', title: 'Titel', link: 'Link', material: 'Material',
  note: 'Notiz', purpose: 'Zweck', wish_until: 'Gewünscht bis', state: 'Stand', colors: 'Farben', quantity: 'Anzahl', catalog_answers: 'Antworten im Katalog',
  suggestion: 'Vorschlag', parts_done: 'Teile fertig', parts_total: 'Teile gesamt', pickup_hint: 'Abholhinweis', ready_for_pickup_at: 'Abholbereit am',
  reject_reason: 'Grund der Ablehnung', parts_list: 'Teile', color_name: 'Farbe', color_code: 'Farbcode', printed: 'Gedruckt', appointment: 'Termin', day: 'Tag',
  time: 'Zeit', sender: 'Von', changed_at: 'Geändert am', messages: 'Nachrichten', text: 'Text', files: 'Dateien', kind: 'Art', generated_at: 'Erzeugt am',
  picked_up_at: 'Abgeholt am', finished_print_photo: 'Foto vom fertigen Druck', mime_type: 'Typ', photos: 'Fotos', width_px: 'Breite', height_px: 'Höhe',
  on: 'Gehört zu', address: 'Adresse', from_outside_home_network: 'Von außerhalb des Heimnetzes', signed_in_with_two_factor: 'Mit Zwei-Faktor angemeldet',
  virus_check: 'Virenprüfung', workshop_check: 'Prüfung durch Werkstatt', size_in_bytes: 'Größe in Byte', two_factor_set_up: 'Zwei-Faktor eingerichtet',
  ip_addresses: 'Internetadressen', events: 'Ereignisse', delete_days: 'Löschfrist in Tagen', ip_days: 'Adressen in Tagen',
  alternatives: 'Andere passende Materialien', justification: 'Begründung', follow_up: 'Werkstatt meldet sich dazu', ranking: 'Punkte je Material', points: 'Punkte',
  hex: 'Farbwert',
});
/** Labels that depend on the section (the same key means something else there) */
const SECTION_CAPTIONS = /** @type {Record<string, Record<string, string>>} */ ({
  sessions: { valid_until: 'Anmeldung gültig bis', created_at: 'Angemeldet seit' },
  invitations: { valid_until: 'Link gültig bis', active: 'Link noch nutzbar', used_at: 'Link benutzt am' },
  messages: { created_at: 'Gesendet am' },
  files: { name: 'Dateiname', kind: 'Dateiart', generated_at: 'Hochgeladen am' },
  loose_files: { name: 'Dateiname', kind: 'Dateiart', generated_at: 'Hochgeladen am' },
  photos: { generated_at: 'Hochgeladen am' },
  loose_photos: { generated_at: 'Hochgeladen am' },
  finished_print_photo: { generated_at: 'Von der Werkstatt aufgenommen am' },
  suggestion: { suggestion: 'Vorgeschlagenes Material' },
  ranking: { kind: 'Material' },
  catalog_answers: { place: 'Einsatzort', heat: 'Wärme', load: 'Belastung', chemistry: 'Wasser, Öl und Chemie', food: 'Lebensmittel und Haut', look: 'Aussehen' },
});

/** The format of the readable data (English keys) */
const FORMAT = /** @type {import('./info-readable.js').ReadableFormat} */ ({ timeKeys: TIME_KEY, rename: RENAME, yesNo: YES_NO, values: VALUES, suffix: '_readable',
  only: { name: 'kind', key: 'login_log' } });

/**
 * Make the data of the gateway readable: times as ISO text (with "..._readable" next to it), technical keys and values in understandable words.
 * @param {any} value
 * @param {string} zone
 * @param {string} [key] key under which the value stands
 * @returns {any}
 */
export function makeReadable(value, zone, key = '') {
  return makeReadableBy(FORMAT, value, zone, key);
}

/**
 * The deadlines of the information in words.
 * @param {number} deleteDays
 * @param {number} ipDays
 * @returns {Record<string, any>}
 */
function deadlinesText(deleteDays, ipDays) {
  return {
    delete_days: deleteDays, ip_days: ipDays,
    account: 'Dein Konto gilt so lange, wie bei der Einladung festgelegt (gerechnet ab dem Einlösen der Einladung). Läuft es ab, löscht der Gast-Zugang es '
      + `${deleteDays} ${plural(deleteDays, 'Tag', 'Tage')} danach samt Wünschen, Nachrichten und Dateien. Ein dauerhaftes Konto läuft nicht ab.`,
    wishes: `Abgeschlossene Wünsche (abgeholt, abgelehnt, zurückgezogen) löscht der Gast-Zugang ${deleteDays} ${plural(deleteDays, 'Tag', 'Tage')} nach dem Abschluss.`,
    ip_addresses: `Deine Internetadresse steht zum Schutz der Anmeldung ${ipDays} ${plural(ipDays, 'Tag', 'Tage')} im Anmeldeprotokoll des Gast-Zugangs, ` +
      `dann löscht der Gast-Zugang sie.`,
    sessions: 'Eine Anmeldung von außerhalb des Heimnetzes gilt höchstens 12 Stunden (nach 2 Stunden ohne Nutzung endet sie früher), im Heimnetz 7 Tage.',
    files: 'Dateien ohne Wunsch löscht der Gast-Zugang nach 24 Stunden, nicht abgeholte nach 7 Tagen.',
    events: 'Meldungen des Gast-Zugangs an die App (nur Nummern, kein Name) bleiben bis zu 30 Tage nach der Übernahme durch die App.',
  };
}

/** Who gets the data, in words (the guest reads it) */
const RECIPIENTS = 'Die Werkstatt, die diesen Gast-Zugang betreibt (ihre App holt deine Wünsche, Nachrichten, Fotos und Dateien ab). Keine Werbung, kein Verkauf. '
  + 'Hat die Werkstatt Meldungen über Telegram, ntfy, E-Mail oder Webhooks eingeschaltet, sehen diese Dienste den Text der Meldung. Darin kann der Titel eines '
  + 'Wunschs vorkommen, deinen Namen setzt die App nicht ein. '
  + 'Bei Zugang von außen sehen Dienste dazwischen Daten: der Vermittler vor dem Gast-Zugang beim Betreiber (Reverse-Proxy), der Anbieter, der den Namen der Adresse '
  + 'in die Internetadresse der Werkstatt übersetzt (DynDNS-Anbieter; er sieht die Adresse der Werkstatt, nicht deine), und die Stelle, die das Zertifikat für die '
  + 'verschlüsselte Verbindung ausstellt (Zertifizierungsstelle, z. B. Let\'s Encrypt; sie sieht den Namen der Adresse, Zertifikate sind öffentlich protokolliert).';

/**
 * The information with frame and readable data.
 * @param {{ raw: Record<string, any>, workshop: string, contact: string, deleteDays: number, ipDays: number, zone: string, nowSec: number }} p
 * @returns {Record<string, any>}
 */
export function guestInfo({ raw, workshop, contact, deleteDays, ipDays, zone, nowSec }) {
  return {
    kind: 'Auskunft nach Art. 15 DSGVO (Gast-Zugang)',
    created: new Date(nowSec * MS_PER_SEC).toISOString(),
    created_readable: readable(nowSec, zone),
    responsible: { workshop: workshop || 'Nicht eingetragen',
      contact: contact || 'Kein Kontakt für Datenschutzfragen eingetragen. Frag die Person, die dich eingeladen hat.' },
    purposes: ['Deine Druckwünsche bearbeiten und dir den Stand zeigen', 'Dein Konto verwalten (Anmeldung, Ablauf, Sperre)',
      'Den Gast-Zugang vor Missbrauch schützen (Internetadresse, Fehlversuche)'],
    recipients: RECIPIENTS,
    retention: deadlinesText(deleteDays, ipDays),
    rights: 'Du kannst Auskunft verlangen (das ist diese Datei), falsche Angaben berichtigen lassen, die Löschung oder Einschränkung verlangen, widersprechen '
      + 'und deine Daten in einem gängigen Format erhalten. Dein Konto kannst du jederzeit selbst löschen („Mein Konto“).',
    complaint: 'Du kannst dich bei der Datenschutz-Aufsichtsbehörde deines Bundeslands beschweren.',
    gateway: makeReadable(raw, zone),
    note: 'Die Auskunft zeigt nur den Teil im Gast-Zugang. Was die Werkstatt in ihrer App zu dir gespeichert hat (angenommene Wünsche, Projekte), '
      + 'bekommst du auf Anfrage direkt von der Werkstatt.',
  };
}

/** Key as a label: the label of the section, else the German label, or the words of the key capitalized. @param {string} k @param {string} [parent] @returns {string} */
const caption = (k, parent = '') => SECTION_CAPTIONS[parent]?.[k] ?? CAPTIONS[k] ?? (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));
/** The format of the text (labels in German, the guest reads them) */
const TEXT_FORMAT = /** @type {import('./info-readable.js').TextFormat} */ ({ suffix: '_readable', none: 'Keine', yes: 'Ja', no: 'Nein', caption });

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
 * The information as readable text (instead of JSON).
 * @param {Record<string, any>} a result of guestInfo
 * @returns {string}
 */
export function infoText(a) {
  const head = [a.kind, `Erstellt: ${a.created_readable}`, '', `Verantwortlich: ${a.responsible.workshop}`, `Kontakt für Datenschutzfragen: ${a.responsible.contact}`, '',
    'Wofür deine Daten gebraucht werden:', ...a.purposes.map((/** @type {string} */ z) => `- ${z}`), '',
    `Wer sie bekommt: ${a.recipients}`, '', 'Wie lange sie gespeichert bleiben:',
    ...Object.entries(a.retention).filter(([k]) => !['delete_days', 'ip_days'].includes(k)).map(([k, v]) => `- ${caption(k)}: ${v}`), '',
    `Deine Rechte: ${a.rights}`, a.complaint, '', 'Deine Daten im Gast-Zugang:'];
  const data = Object.entries(a.gateway).flatMap(([k, v]) => lines(k, v, '  ', a.gateway));
  return `${[...head, ...data, '', a.note].join('\n')}\n`;
}
