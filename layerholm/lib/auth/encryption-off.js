// Command `--encryption-off` of server.js (K1c): switch the backup encryption off on purpose from the command line.
// Why: with a broken key (encryption on, key unusable) every write of a backup stops (K1b). If the start also needs a snapshot for the
// move to the English names, the app does not start at all, so the owner cannot reach the button in the settings. This command does what the
// button for switching the encryption off on purpose does (same setting, same log line) and works only in the state "broken". With a good key it
// refuses and names the way through the settings (that needs the password); with the encryption off or never set up there is nothing to do.
import { createLog } from '../util/log.js';
import { settingSet } from '../core/setting-save.js';
import { ENCRYPTION_SETTING, encryptionMode, encryptionStored } from './backup-setting.js';
import { SWITCHED_OFF_TEXT } from './backup-key.js';

/** The command line switch */
export const ENCRYPTION_OFF_FLAG = '--encryption-off';
/** Return values: done or nothing to do, refused (key is fine), failed */
export const EXIT = Object.freeze({ done: 0, refused: 1, failed: 2 });

/** Where to find it in the settings, for the refusal */
const WAY_THROUGH_SETTINGS = 'Einstellungen › Datensicherung & Export › Sicherungspakete verschlüsseln › Ausschalten '
  + '(dafür brauchst du das Passwort oder den Wiederherstellungscode)';

/**
 * Stored text of the setting.
 * @param {import('../core/types.js').Db} db
 * @returns {{ names: string[], value: string|null }} names of the rows that exist, value of the first
 */
function settingRows(db) {
  const rows = /** @type {{ key: string, value: string }[]} */ (db.prepare(
    'SELECT key, value FROM settings WHERE key = ?').all(ENCRYPTION_SETTING));
  return { names: rows.map((r) => r.key), value: rows.length ? rows[0].value : null };
}

/**
 * Switch the encryption off on purpose when (and only when) its key is unusable. Writes `{ enabled: false }` (with the echo of K1) into every row of
 * the setting and adds the same log line as the button. Never touches a backup file.
 * @param {import('../core/types.js').Db} db opened database
 * @param {{ say?: (line: string) => void }} [opt] output (default console.log)
 * @returns {number} return value (EXIT)
 */
export function encryptionOffRun(db, { say = console.log } = {}) {
  /** @type {{ names: string[], value: string|null }} */ let rows;
  try { rows = settingRows(db); } catch { say('Die Datenbank hat keine Einstellungen. Es gibt nichts auszuschalten.'); return EXIT.done; }
  const { mode } = encryptionMode(rows.value);
  if (mode === 'on') {
    say('Die Verschlüsselung der Sicherungen ist eingeschaltet und ihr Schlüssel ist in Ordnung. Dieser Befehl schaltet sie deshalb nicht aus. '
      + `Schalte sie in der Oberfläche aus: ${WAY_THROUGH_SETTINGS}. Nichts wurde geändert.`);
    return EXIT.refused;
  }
  if (mode !== 'broken') {
    say(mode === 'off' ? 'Die Verschlüsselung der Sicherungen ist schon bewusst ausgeschaltet. Nichts wurde geändert.'
      : 'Die Verschlüsselung der Sicherungen ist nicht eingeschaltet. Nichts wurde geändert.');
    return EXIT.done;
  }
  try {
    for (const name of rows.names) settingSet(db, name, encryptionStored({ enabled: false }));
    createLog({ db }).event('warn', 'Sicherung', SWITCHED_OFF_TEXT);
  } catch (e) { say(`Die Verschlüsselung konnte nicht ausgeschaltet werden: ${e instanceof Error ? e.message : String(e)}`); return EXIT.failed; }
  say('Die Verschlüsselung der Sicherungen ist ausgeschaltet. Neue Sicherungen liegen im Klartext, schon geschriebene verschlüsselte bleiben mit ihrem '
    + 'Passwort lesbar. Starte Layerholm neu und richte die Verschlüsselung in der Oberfläche neu ein (Einstellungen › Datensicherung & Export).');
  return EXIT.done;
}

/** Help text of the command (German, shown by `--encryption-off --help`) */
export const ENCRYPTION_OFF_HELP = [
  `${ENCRYPTION_OFF_FLAG}  Verschlüsselung der Sicherungen bewusst ausschalten (Notfall)`,
  '',
  'Wirkt wie der Knopf „Verschlüsselung bewusst ausschalten“ unter Einstellungen › Datensicherung & Export und schreibt denselben Eintrag ins Protokoll.',
  'Greift nur, wenn die Verschlüsselung eingeschaltet, ihr Schlüssel aber fehlt oder beschädigt ist. Dann schreibt Layerholm keine Sicherungen mehr, und',
  'bei einem Update mit Umstieg auf die englischen Namen startet es gar nicht. Bei einem guten Schlüssel lehnt der Befehl ab (ausschalten geht dann nur in',
  'der Oberfläche, mit Passwort). Der Befehl ändert keine Sicherungsdatei. Neue Sicherungen liegen danach im Klartext; schon geschriebene verschlüsselte',
  'bleiben mit ihrem Passwort lesbar. Layerholm anhalten, den Befehl mit demselben Datenordner wie der Dienst aufrufen, Layerholm neu starten.',
].join('\n');
