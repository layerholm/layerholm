// Guest data in the app (M9: guests exist only through the gateway): deleting ALL data of a guest (guestDataRemove, details in lib/guests/guest-workshop.js;
// counterpart in the notice: DELETE_TEXT) and the frame of the disclosure (infoFrame).
// Entry: createGuestData({ db, DATA_DIR, places }) → { deleteGuestData, deleteOldRemnants }.
import { DELETED_NAME, guestNamesRemove } from '../gateway/gateway-guest-delete.js';
import { namesInLogDelete, wishesRemove } from './guest-workshop.js';
import { wishTraces, wishTracesDrop } from './wish-traces.js';
import { plural } from '../util/util.js';

/** Deletion period of the guest gateway after an account expires, in days (setting gateway_delete_days) */
const GATEWAY_DELETE_DAYS_DEFAULT = 30;
/** Months a backup with the defaults (7 daily, 4 weekly, 12 monthly) reaches back; otherwise backupMonths (lib/core/retention.js) computes it */
export const BACKUP_MONTHS_DEFAULT = 13;

/**
 * How long backups and copies before update, restore and rollback are kept; source for the disclosure and its places.
 * @param {number} months months by backup tiers (backupMonths)
 * @returns {{ regular: string, copies: string }} regular: the regular backups; copies: the copies before interventions
 */
export function backupSpan(months) {
  const m = Number(months) > 0 ? Math.round(Number(months)) : BACKUP_MONTHS_DEFAULT;
  const rule = m === BACKUP_MONTHS_DEFAULT ? ' nach den Vorgaben (7 tägliche, 4 wöchentliche, 12 monatliche)' : ' nach den Einstellungen der Werkstatt';
  return { regular: `Bis zu rund ${m} ${plural(m, 'Monat', 'Monate')}${rule}`,
    copies: 'dazu die letzten drei Kopien „vorher“ (vor dem Zurückspielen; ohne Zeitgrenze, nur der Zahl nach begrenzt), die Kopien vor einem Update '
      + '(höchstens zwei) und die Kopien vor einem Rückweg auf die alte Fassung; Update- und Rückweg-Kopien sowie beiseitegelegte Tabellen aus dem Namensumstieg '
      + 'löscht die App spätestens nach 90 Tagen' };
}

/** Time in ms from ISO or SQLite CURRENT_TIMESTAMP ("JJJJ-MM-TT HH:MM:SS", UTC); empty = 0. @param {unknown} value @returns {number} */
export function timeMs(value) {
  const text = String(value || '');
  if (!text) return 0;
  const ms = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? `${text.replace(' ', 'T')}Z` : text);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * What is dropped when a guest account is deleted and what stays – exactly as guestDataRemove does it (log: lib/util/log.js, 90 days).
 * @type {string}
 */
export const DELETE_TEXT = 'Beim Löschen löscht die Werkstatt alles von dir: dein Konto, deine Sitzungen und Einladungen, '
  + 'alle Wünsche (auch angenommene) mit Nachrichten, Links, Terminen '
  + 'und Abholung, Fotos, Dateien, noch nicht gedruckte Aufträge in der Warteschlange, Protokollzeilen mit deinem Namen und das Anmeldeprotokoll. '
  + 'Druckaufträge, die die Werkstatt schon gedruckt hat, bleiben in ihrer eigenen Übersicht ohne deinen Namen und ohne deine Dateien (nur Datum, Dauer, Kosten, Verbrauch). '
  + 'Steht dein Name auf einer Rechnung, bleibt er dort (Geschäftsunterlage). Schon verschickte Meldungen lassen sich nicht zurückholen. '
  + 'Was die Werkstatt selbst von Hand unter deinem Namen angelegt hat, bleibt stehen, weil die App es nicht mit deinem Konto verbindet. '
  + 'Das Protokoll der App enthält Adressen nur gekürzt und bleibt bis zu 90 Tage. Alte Sicherungen enthalten deine Daten bis zum Ende ihrer Aufbewahrungsfrist '
  + '(nach den Vorgaben rund 13 Monate, die Kopie auf dem NAS eingeschlossen). Ein Zurückspielen einer Sicherung holt gelöschte Gäste und ihre Daten nicht zurück: '
  + 'Die App löscht sie danach erneut (die Löschliste merkt sich dafür nur eine Nummer und einen verschlüsselten Abdruck des Namens, nie den Namen; '
  + 'eine Löschung, die kurz warten muss, trägt ihn bis zur Ausführung). '
  + 'Läuft dein Zugang über die Gast-Pforte, löscht die App zuerst dort dein Konto, deine Wünsche, Nachrichten, Dateien, Fotos und Sitzungen samt Anmeldeprotokoll '
  + '(Adressen) und danach in der App. Die Pforte speichert deine Internetadresse zum Schutz der Anmeldung und löscht sie nach 7 Tagen. '
  + 'Ist die Gast-Pforte gerade nicht erreichbar, holt die App die Löschung dort nach, sobald sie wieder antwortet; '
  + 'bis dahin besteht dein Konto in der Pforte noch. '
  + 'Das Löschprotokoll der App hält nur Zeit und Anzahlen fest, nie deinen Namen. ';

/** Text used when no contact for privacy questions is set (setting guest_privacy_contact) */
const CONTACT_MISSING = 'Kein Kontakt für Datenschutzfragen eingetragen. Frage die Person, die dich eingeladen hat.';

/**
 * The "Konto" row of the retention periods: a gateway guest counts from redemption for the chosen duration (f3d3-5).
 * @param {number} gatewayDays gateway deletion period after expiry
 * @returns {{ what: string, deadline: string }}
 */
function accountDeadline(gatewayDays) {
  const end = '(ein dauerhaftes Konto läuft nicht ab, lässt sich aber jederzeit löschen)';
  return { what: 'Konto (Gast-Pforte)', deadline: 'Das Konto gilt so lange, wie bei der Einladung oder beim Verlängern festgelegt, gerechnet ab dem Einlösen der Einladung. '
    + `Läuft es ab, löscht die Pforte es ${gatewayDays} ${plural(gatewayDays, 'Tag', 'Tage')} nach Ablauf samt abgeschlossenen Wünschen ${end}` };
}

/** Purposes of processing for the disclosure */
const INFO_PURPOSES = Object.freeze(['Deine Druckwünsche bearbeiten und dir den Stand zeigen', 'Dein Konto verwalten (Anmeldung, Fristen, Sperre)',
  'Die Pforte vor Missbrauch schützen (Internetadresse, Fehlversuche)']);
/** Recipients for the disclosure, with the services between guest and gateway for access from outside */
const INFO_RECIPIENT = 'Die Werkstatt. Keine Werbung, kein Verkauf. Hat sie Meldungen über Telegram, ntfy, E-Mail oder Webhooks eingeschaltet, sehen diese '
  + 'Dienste den Text der Meldung. Darin kann der Titel eines Wunschs vorkommen, deinen Namen setzt die App nicht ein. '
  + 'Bei Zugang von außen sehen Dienste dazwischen Daten: der Vermittler vor der Pforte beim Betreiber (Reverse-Proxy), der Anbieter, der den Namen der Adresse '
  + 'in die Internetadresse der Werkstatt übersetzt (DynDNS-Anbieter; er sieht die Adresse der Werkstatt, nicht deine) und die Stelle, die das Zertifikat für die '
  + 'verschlüsselte Verbindung ausstellt (Zertifizierungsstelle, z. B. Let\'s Encrypt; sie sieht den Namen der Adresse, Zertifikate sind öffentlich protokolliert).';

/**
 * Frame of the disclosure (bk2-c4): whom to ask, what the data is for, how long it stays, who receives it and which rights exist -
 * built from the same details as the privacy notice.
 * @param {{ workshop: string, contact: string }} who workshop name (biz_name) and contact (guest_privacy_contact), both may be empty
 * @param {{ gatewayDeleteDays?: number, backupMonths?: number }} [place] gatewayDeleteDays: deletion period of the gateway after expiry (default 30);
 *   backupMonths: months of the backup tiers (default 13)
 * @returns {{ privacy_contact: string, purposes: string[], recipients: string, retention_periods: Array<{ what: string, deadline: string }>, rights: string }}
 */
export function infoFrame(who, place = {}) {
  const gatewayDays = Number(place.gatewayDeleteDays) || GATEWAY_DELETE_DAYS_DEFAULT;
  const account = accountDeadline(gatewayDays);
  const span = backupSpan(place.backupMonths || BACKUP_MONTHS_DEFAULT);
  return {
    privacy_contact: who.contact || CONTACT_MISSING,
    purposes: [...INFO_PURPOSES],
    recipients: INFO_RECIPIENT,
    retention_periods: [
      account,
      { what: 'Anmeldungen in der Gast-Pforte', deadline: 'Sitzungen höchstens 12 Stunden von außen, 7 Tage im Heimnetz; abgeschlossene Wünsche löscht die Pforte '
        + `${gatewayDays} ${plural(gatewayDays, 'Tag', 'Tage')} nach dem Abschluss` },
      { what: 'Internetadressen in der Gast-Pforte', deadline: 'Zum Schutz der Anmeldung gespeichert, nach 7 Tagen gelöscht '
        + '(gekürzt auch im Journal des Rechners, dessen Dauer der Betreiber bestimmt)' },
      { what: 'Dateien', deadline: 'Lose Dateien 24 Stunden, nicht abgeholte 7 Tage' },
      { what: 'Ereignisse der Gast-Pforte', deadline: '30 Tage nach der Übernahme durch die App, ohne Namen' },
      { what: 'Protokoll der App (Adressen nur gekürzt)', deadline: '90 Tage; Zeilen mit deinem Namen löscht die Werkstatt mit deinem Konto' },
      { what: 'Löschprotokoll', deadline: 'Ein Jahr, nur Zeit und Anzahlen, nie dein Name' },
      { what: 'Löschliste', deadline: 'Dauerhaft, nur Nummer und verschlüsselter Abdruck deines Namens. Ein Zurückspielen einer Sicherung holt gelöschte Gäste nicht zurück.' },
      { what: 'Sicherungen (auch auf dem NAS)', deadline: `${span.regular}, ${span.copies}. Sie enthalten deine Daten, solange sie liegen.` },
    ],
    rights: 'Du kannst Auskunft verlangen (diese Datei), Berichtigung und Löschung, und dich bei der zuständigen Datenschutz-Aufsichtsbehörde beschweren (Beschwerderecht).',
  };
}

/**
 * Names to replace on deletion: the account name; without an account (after restoring a backup, m9p-1) the name remains only in the wishes.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {string[]} at least one entry (a placeholder name for a deleted guest if no name can be found: notes and person are still cleaned)
 */
function guestNames(db, userId) {
  const guest = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  if (guest) return [String(guest.name)];
  const imWish = [...db.prepare('SELECT user_name FROM wishes WHERE user_id = ?').all(userId), ...wishTraces(db, userId)].map((w) => String(w.user_name ?? ''));
  const names = [...new Set(imWish.filter((n) => n && n !== DELETED_NAME))];
  return names.length ? names : [DELETED_NAME];
}

/**
 * Remove all data of a deleted guest: all their wishes (accepted ones too) with history, photo, file, preview, library copy and open entries
 * of the queue; projects, prints and finished entries of the workshop lose name, wish and guest files and remain as history; sessions and
 * rows with the name in the log are gone (details: lib/guests/guest-workshop.js). Counterpart in the notice: DELETE_TEXT.
 * @param {import('../core/types.js').Db} db
 * @param {string|import('./guest-workshop.js').Places} places data folder or the places of the workshop (with dataDir)
 * @param {number} userId account
 * @returns {number} deleted wishes
 */
export function guestDataRemove(db, places, userId) {
  const wo = typeof places === 'string' ? { dataDir: places } : places;
  const names = guestNames(db, userId);
  for (const name of names) guestNamesRemove(db, userId, name); // first: project notes without the guest's rows, while message and link are still on the wish
  const live = db.prepare('SELECT * FROM wishes WHERE user_id = ?').all(userId), gone = wishTraces(db, userId); // gone: deleted by the workshop before
  wishesRemove(db, wo, [...live, ...gone], names);
  wishTracesDrop(db, userId);
  namesInLogDelete(db, names);
  const info = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gateway_inquiry_open'").get();
  if (info) db.prepare('DELETE FROM gateway_inquiry_open WHERE ext_id = ?').run(userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return live.length;
}

/**
 * Remove wishes of earlier guest deletions: until the version before 10 Dec, accepted wishes without an account stayed behind under a placeholder name. That no longer applies
 * (owner decision: everything of the guest is gone); the call at start and after restore cleans them up. Also affects wishes without account and without name.
 * @param {import('../core/types.js').Db} db
 * @param {import('./guest-workshop.js').Places} places
 * @returns {number} removed wishes
 */
export function oldLeftoversRemove(db, places) {
  const rest = db.prepare('SELECT * FROM wishes WHERE user_id IS NULL AND user_name = ?').all(DELETED_NAME);
  return wishesRemove(db, places, rest, [DELETED_NAME]);
}

/**
 * Guest data in the app.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {string} deps.DATA_DIR
 * @param {() => Omit<import('./guest-workshop.js').Places, 'dataDir'>} [deps.places] further places of the workshop (queue, archive, library); read only at deletion time
 * @returns {{ deleteGuestData: (userId: number) => number, deleteOldRemnants: () => number }}
 */
export function createGuestData({ db, DATA_DIR, places = () => ({}) }) {
  /** Places of the workshop including the data folder. @returns {import('./guest-workshop.js').Places} */
  const wo = () => ({ ...places(), dataDir: DATA_DIR });
  return { deleteGuestData: (userId) => guestDataRemove(db, wo(), userId), deleteOldRemnants: () => oldLeftoversRemove(db, wo()) };
}
